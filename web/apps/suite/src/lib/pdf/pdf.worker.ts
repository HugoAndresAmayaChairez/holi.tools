import start, { Desk, jpeg_channels, jpeg_page, pixel_page, type Image } from "@holi/wasm-pdf";
import { openPhoto } from "../image/open";
import { LADDER, LEVELS, paperSize, type Level, type Paper, type Strength } from "./plan";

export interface SourceFile {
  id: number;
  blob: Blob;
  password?: string;
}
export interface Art {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
export interface MakeJob {
  sources: SourceFile[];
  groups: Float32Array[];
  arts: Art[];
  /** What is written on the pages: group, page of the group, text and look. */
  lines?: [group: number, page: number, text: string, look: Float32Array][];
  /** Leave out what the files say about themselves. */
  clean?: boolean;
  level: Level;
  /** Largest size of each file, in bytes; only with the level "target". */
  target: number;
  password?: string;
}
export interface Opened {
  pages: number;
  wasLocked: boolean;
  signed: boolean;
}
export interface Made {
  blob: Blob;
  /** False when even the lightest settings did not reach the target. */
  fits: boolean;
}
export type Trouble = "locked" | "password" | "broken" | "memory";
export type Ask =
  | { type: "open"; file: SourceFile }
  | { type: "photo"; blob: Blob; paper: Paper; sheet?: readonly [number, number] }
  | { type: "make"; job: MakeJob }
  | { type: "close"; source: number };
export type Answer = { id: number } & ({ done: unknown } | { trouble: Trouble } | { step: number; steps: number });

const PDF = "application/pdf";
let desk: Desk;
const ready = start().then(() => {
  desk = new Desk();
});
const loaded = new Map<number, Opened>();

async function open(file: SourceFile): Promise<Opened> {
  const known = loaded.get(file.id);
  if (known) return known;
  const bytes = new Uint8Array(await file.blob.arrayBuffer());
  const [pages, wasLocked, signed] = desk.open(file.id, bytes, file.password);
  const facts = { pages, wasLocked: !!wasLocked, signed: !!signed };
  loaded.set(file.id, facts);
  return facts;
}

/* ---------- photos ---------- */
const blobOf = (bytes: Uint8Array | undefined): Blob => {
  if (!bytes) throw "broken";
  return new Blob([bytes as BlobPart], { type: PDF });
};
async function photo(file: Blob, paper: Paper, [width, height] = paperSize(paper)): Promise<Blob> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // A normal JPEG goes in as it is, without losing anything. The rest are drawn first.
  if ([1, 3].includes(jpeg_channels(bytes))) return blobOf(jpeg_page(bytes, width, height, paper.margin));
  const bitmap = await openPhoto(file).catch(() => {
    throw "broken";
  });
  const scale = Math.min(1, 6000 / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const pixels = pen.getImageData(0, 0, canvas.width, canvas.height);
  const jpeg = await import("@jsquash/jpeg/encode");
  const light = jpeg_page(new Uint8Array(await jpeg.default(pixels, { quality: 92 })), width, height, paper.margin);
  if (!/png|gif|bmp/.test(file.type)) return blobOf(light);
  // Screenshots and drawings stay exact unless that weighs far more.
  const exact = pixel_page(new Uint8Array(pixels.data.buffer), pixels.width, pixels.height, width, height, paper.margin);
  return blobOf(exact && light && exact.length > light.length * 1.6 ? light : exact);
}

/* ---------- making images lighter ---------- */
/** Finished images by content and strength, so trying another setting or order is quick. */
const done = new Map<string, Uint8Array | null>();
let kept = 0;
const keyOf = (image: Image, { dpi, quality }: Strength) => `${image.hash} ${Math.round(image.shown_width)} ${Math.round(image.shown_height)} ${dpi} ${quality}`;

/** A lighter JPEG of an image, or null when the original is better. */
async function lighter(image: Image, strength: Strength): Promise<Uint8Array | null> {
  const key = keyOf(image, strength);
  const known = done.get(key);
  if (known !== undefined) return known;
  const made = await squeeze(image, strength).catch((error) => {
    console.warn(error);
    return null;
  });
  const good = made && made.length < image.weight * 0.92 ? made : null;
  kept += good?.length ?? 0;
  if (kept > 150e6) {
    done.clear();
    kept = good?.length ?? 0;
  }
  done.set(key, good);
  return good;
}
async function squeeze(image: Image, { dpi, quality }: Strength): Promise<Uint8Array | null> {
  const { width, height, channels } = image;
  const wanted = Math.max((image.shown_width / 72) * dpi / width, (image.shown_height / 72) * dpi / height);
  const scale = wanted > 0.85 ? 1 : Math.max(wanted, 1 / Math.min(width, height));
  const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  if (size.width * size.height > 60e6) return null;
  const found = desk.image_data(image.object, image.generation);
  if (!found) return null;
  const isJpeg = found.jpeg;
  const bytes = found.take();
  let from: Blob | ImageData;
  if (isJpeg) from = new Blob([bytes as BlobPart], { type: "image/jpeg" });
  else {
    const pixels = new ImageData(width, height);
    const { data } = pixels;
    for (let at = 0, read = 0; at < data.length; at += 4, read += channels) {
      data[at] = bytes[read];
      data[at + 1] = bytes[channels === 1 ? read : read + 1];
      data[at + 2] = bytes[channels === 1 ? read : read + 2];
      data[at + 3] = 255;
    }
    from = pixels;
  }
  // The page already says how to read these colours, so nothing is converted.
  const options: ImageBitmapOptions = { colorSpaceConversion: "none", imageOrientation: "none" };
  if (scale < 1) Object.assign(options, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: "high" });
  const bitmap = await createImageBitmap(from, options).catch(() => createImageBitmap(from));
  const canvas = new OffscreenCanvas(size.width, size.height);
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const jpeg = await import("@jsquash/jpeg/encode");
  const gray = channels === 1;
  return new Uint8Array(await jpeg.default(pen.getImageData(0, 0, size.width, size.height), { quality, ...(gray && { color_space: 1 }) }));
}

/** Newer requests make the older ones stop. */
let newest = 0;

async function make(id: number, job: MakeJob, progress: (step: number, steps: number) => void): Promise<Made[]> {
  newest = id;
  const check = () => {
    if (newest !== id) throw "stale";
  };
  for (const file of job.sources) {
    await open(file);
    check();
  }
  desk.clear_pictures();
  for (const art of job.arts) desk.add_picture(art.width, art.height, new Uint8Array(art.data.buffer));

  const made: Made[] = [];
  const share = 1 / job.groups.length;
  const save = () => new Blob([desk.save(job.password || undefined) as BlobPart], { type: PDF });

  const build = (at: number) => {
    for (const [group, page, text, look] of job.lines ?? []) if (group === at) desk.add_line(page, text, look);
    desk.build(job.groups[at]);
    if (job.clean) desk.scrub();
  };
  for (const at of job.groups.keys()) {
    const tell = (part: number) => progress((at + part) * share, 1);
    build(at);
    if (job.level === "none") {
      made.push({ blob: save(), fits: true });
      tell(1);
      await pause();
      check();
      continue;
    }
    const images = desk.images();
    const shrink = async (strength: Strength, from: number, to: number) => {
      let weight = 0;
      for (const [index, image] of images.entries()) {
        const smaller = await lighter(image, strength);
        weight += Math.min(smaller?.length ?? Infinity, image.weight);
        tell(from + ((to - from) * (index + 1)) / images.length);
        await pause();
        check();
      }
      return weight;
    };
    const use = (strength: Strength) => {
      for (const image of images) {
        const smaller = done.get(keyOf(image, strength));
        if (smaller) desk.replace_image(image.object, image.generation, smaller);
      }
    };
    if (job.level !== "target") {
      const strength = LEVELS[job.level];
      await shrink(strength, 0, 0.95);
      // The memory of finished images may have been emptied halfway.
      for (const image of images) if (!done.has(keyOf(image, strength))) await lighter(image, strength);
      check();
      use(strength);
      made.push({ blob: save(), fits: true });
    } else {
      const plain = save();
      if (plain.size <= job.target) made.push({ blob: plain, fits: true });
      else {
        const rest = plain.size - images.reduce((sum, image) => sum + image.weight, 0);
        // Halving the ladder finds the best strength that fits in four or five tries.
        let low = 0;
        let high = LADDER.length - 1;
        let step = 0;
        while (low < high) {
          const middle = (low + high) >> 1;
          build(at);
          const weight = await shrink(LADDER[middle], step * 0.16, (step + 1) * 0.16);
          step++;
          if (weight + rest * 1.01 <= job.target) high = middle;
          else low = middle + 1;
        }
        for (; ; low++) {
          build(at);
          await shrink(LADDER[low], 0.8, 0.95);
          use(LADDER[low]);
          const blob = save();
          const fits = blob.size <= job.target;
          if (fits || low === LADDER.length - 1) {
            made.push({ blob: blob.size < plain.size ? blob : plain, fits });
            break;
          }
        }
      }
    }
    images.forEach((image) => image.free());
    tell(1);
  }
  desk.clear_pictures();
  return made;
}
/** Let newer messages in. */
const pause = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve();
  };
  port2.postMessage(0);
});

/** One at a time: the desk holds a single document being made. */
let line: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<{ id: number } & Ask>) => {
  const { id } = data;
  const reply = (answer: Record<string, unknown>) => self.postMessage({ id, ...answer });
  if (data.type === "make") newest = id;
  line = line.then(async () => {
    try {
      await ready;
      if (data.type === "open") reply({ done: await open(data.file) });
      else if (data.type === "photo") reply({ done: await photo(data.blob, data.paper, data.sheet) });
      else if (data.type === "close") {
        desk.close(data.source);
        loaded.delete(data.source);
        reply({ done: null });
      } else if (newest !== id) reply({ trouble: "stale" });
      else reply({ done: await make(id, data.job, (step, steps) => reply({ step, steps })) });
    } catch (error) {
      if (typeof error === "string") return reply({ trouble: error });
      console.error(error);
      reply({ trouble: "memory" });
      // After running out of memory the engine cannot be trusted.
      if (error instanceof WebAssembly.RuntimeError) self.close();
    }
  });
};
