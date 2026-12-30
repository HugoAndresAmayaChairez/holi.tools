import { openPhoto } from "../image/open";
import { clean, LOOKS, pack, type Look } from "./clean";
import { findPage, SMALL, type Pixels } from "./detect";
import { FULL, pageOf, pixelsOf, ratioOf, type Paper, type Quad, type Size } from "./geometry";
import { warp } from "./warp";

export interface Sheet {
  file: Blob;
  quad: Quad;
  look: Look;
  force: number;
  paper: Paper;
}
export interface Open {
  kind: "open";
  file: Blob;
  /** Longest side kept in memory; phones have less room. */
  cap: number;
}
export interface Make {
  kind: "make";
  sheet: Sheet;
  cap: number;
  /** `pdf` packs black and white in one bit per pixel. */
  as: "view" | "jpg" | "pdf";
  most: number;
  quality: number;
}
export interface Looks {
  kind: "looks";
  sheet: Sheet;
  cap: number;
}
export interface Watch {
  kind: "watch";
  frame: ImageBitmap;
}
export interface Opened {
  source: Size;
  quad: Quad;
  found: boolean;
  /** The photo at screen size, to place the corners on. A JPEG, since every page keeps one. */
  small: Size & { blob: Blob };
}
export interface Made {
  size: Size;
  /** Millimetres. */
  page: Size;
  view?: ImageBitmap;
  bytes?: Uint8Array;
  bits: 1 | 8;
  gray: boolean;
}
export interface Answers {
  open: Opened;
  make: Made;
  looks: Record<Look, ImageBitmap>;
  watch: { quad: Quad; sure: number } | null;
}
export type Ask = Open | Make | Looks | Watch;

const reduced = (from: Size, most: number): Size => {
  const scale = Math.min(1, most / Math.max(from.width, from.height));
  return { width: Math.max(1, Math.round(from.width * scale)), height: Math.max(1, Math.round(from.height * scale)) };
};
function pixels(photo: ImageBitmap, size: Size): Pixels {
  const canvas = new OffscreenCanvas(size.width, size.height);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("No canvas");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, size.width, size.height);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(photo, 0, 0, size.width, size.height);
  return pen.getImageData(0, 0, size.width, size.height);
}
const bitmap = (page: Pixels) => createImageBitmap(new ImageData(page.data as Uint8ClampedArray<ArrayBuffer>, page.width, page.height));

/** The last photo and its last straightened page stay ready: a slider asks for them again and again. */
let photo: { file: Blob; full: Pixels } | null = null;
let flat: { sign: string; file: Blob; page: Pixels } | null = null;

async function load(file: Blob, cap: number): Promise<Pixels> {
  if (photo?.file === file) return photo.full;
  photo = flat = null;
  const open = await openPhoto(file);
  photo = { file, full: pixels(open, reduced(open, cap)) };
  open.close();
  return photo.full;
}

async function straight(sheet: Sheet, cap: number, most: number): Promise<{ page: Pixels; paper: Size }> {
  const full = await load(sheet.file, cap);
  const paper = pageOf(ratioOf(sheet.quad, full), sheet.paper);
  const size = pixelsOf(sheet.quad, full, paper, most);
  const sign = JSON.stringify([sheet.quad, size]);
  if (flat?.file !== sheet.file || flat.sign !== sign) flat = { sign, file: sheet.file, page: warp(full, sheet.quad, size) };
  return { page: flat.page, paper };
}

const jobs = {
  async open({ file, cap }: Open): Promise<Opened> {
    const full = await load(file, cap);
    const whole = await bitmap(full);
    const found = findPage(pixels(whole, reduced(full, SMALL)));
    const { width, height } = reduced(full, 1400);
    const canvas = new OffscreenCanvas(width, height);
    const pen = canvas.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(whole, 0, 0, width, height);
    whole.close();
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    return { source: { width: full.width, height: full.height }, quad: found?.quad ?? FULL, found: !!found, small: { width, height, blob } };
  },
  async make({ sheet, cap, as, most, quality }: Make): Promise<Made> {
    const { page, paper } = await straight(sheet, cap, most);
    const done = clean(page, sheet.look, sheet.force);
    const size = { width: done.width, height: done.height };
    const gray = sheet.look === "gray" || sheet.look === "ink";
    if (as === "view") return { size, page: paper, view: await bitmap(done), bits: 8, gray };
    if (as === "pdf" && sheet.look === "ink") {
      const { zlibSync } = await import("fflate");
      return { size, page: paper, bytes: zlibSync(pack(done), { level: 9 }), bits: 1, gray };
    }
    const jpeg = await import("@jsquash/jpeg/encode");
    const data = new ImageData(done.data as Uint8ClampedArray<ArrayBuffer>, done.width, done.height);
    const bytes = new Uint8Array(await jpeg.default(data, { quality, ...(gray && { color_space: 1 }) }));
    return { size, page: paper, bytes, bits: 8, gray };
  },
  async looks({ sheet, cap }: Looks): Promise<Record<Look, ImageBitmap>> {
    const full = await load(sheet.file, cap);
    const small = warp(full, sheet.quad, pixelsOf(sheet.quad, full, pageOf(ratioOf(sheet.quad, full), sheet.paper), 420));
    const made = await Promise.all(LOOKS.map(async (look) => [look, await bitmap(clean(small, look, sheet.force))] as const));
    return Object.fromEntries(made) as Record<Look, ImageBitmap>;
  },
  async watch({ frame }: Watch): Promise<Answers["watch"]> {
    const found = findPage(pixels(frame, reduced(frame, 260)));
    frame.close();
    return found;
  },
};

let line: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<{ id: number; ask: Ask }>) => {
  // One at a time, so two jobs never hold two photos in memory.
  line = line.then(async () => {
    try {
      const job = jobs[data.ask.kind] as (ask: Ask) => Promise<unknown>;
      const answer = await job(data.ask);
      const inside: unknown[] = answer && typeof answer === "object" ? Object.values(answer) : [];
      const moved: Transferable[] = [];
      for (const item of inside) {
        if (item instanceof ImageBitmap) moved.push(item);
        else if (item instanceof Uint8Array) moved.push(item.buffer as ArrayBuffer);
      }
      self.postMessage({ id: data.id, answer }, { transfer: moved });
    } catch (error) {
      console.error(error);
      photo = flat = null;
      self.postMessage({ id: data.id, failed: true });
    }
  });
};
