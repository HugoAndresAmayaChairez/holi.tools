import start, { Vision } from "@holi/wasm-vision";
import { FACE_SIDE, readFaces, type Face } from "./faces";
import { tidy, type Mask } from "./matte";
import { openPhoto } from "./open";
import type { Crop, Subject } from "./plan";

export type Ask =
  | { id: number; job: "faces"; file: Blob }
  | { id: number; job: "mask"; file: Blob; subject: Subject; light: boolean }
  | { id: number; job: "portrait"; file: Blob };
/** A photo ready for a document: only the area around the person. */
export interface Portrait {
  photo: ImageBitmap;
  faces: Face[];
  mask: Mask | null;
  /** Which part of the original this is. */
  part: Crop;
}
export type Answer =
  | { id: number; got: number }
  | { id: number; faces: Face[] }
  | { id: number; mask: Mask }
  | { id: number; portrait: Portrait }
  | { id: number; error: "open" | "net" | "run" };

/** Models, in pieces small enough for the host. They download once and stay in the browser's cache. */
const MODELS = {
  faces: { files: ["faces-1.onnx"], size: 232_589 },
  person: { files: ["person-1.onnx"], size: 6_753_461 },
  thing: { files: ["thing-1.onnx.0", "thing-1.onnx.1"], size: 45_634_269 },
};
type Name = keyof typeof MODELS;
class NetError extends Error {}

let engine: Promise<unknown> | null = null;
const ready = new Map<Name, Promise<Vision>>();
function model(name: Name, got: (part: number) => void): Promise<Vision> {
  const known = ready.get(name);
  if (known) return known;
  const made = (async () => {
    const { files, size } = MODELS[name];
    const all = new Uint8Array(size);
    let at = 0;
    try {
      engine ??= start();
      await engine;
      for (const file of files) {
        const answer = await fetch(`/models/${file}`);
        if (!answer.ok || !answer.body) throw new Error(String(answer.status));
        const reader = answer.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          all.set(value, at);
          at += value.length;
          got(at / size);
        }
      }
      if (at !== size) throw new Error("Incomplete model");
    } catch (error) {
      engine = null;
      throw new NetError(String(error));
    }
    return new Vision(all);
  })();
  ready.set(name, made);
  made.catch(() => ready.delete(name));
  return made;
}

/** Planes of red, green and blue as the models expect them. */
function planes(photo: ImageBitmap, width: number, height: number, square = 0, bgr = false, scale = 1 / 127.5, shift = -1): Float32Array {
  const across = square || width;
  const down = square || height;
  const canvas = new OffscreenCanvas(across, down);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("No canvas");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, width, height);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(photo, 0, 0, width, height);
  const { data } = pen.getImageData(0, 0, across, down);
  const total = across * down;
  const out = new Float32Array(total * 3);
  for (let at = 0; at < total; at++) {
    for (let channel = 0; channel < 3; channel++) out[(bgr ? 2 - channel : channel) * total + at] = data[at * 4 + channel] * scale + shift;
  }
  return out;
}

async function facesOf(photo: ImageBitmap, got: (part: number) => void): Promise<Face[]> {
  const vision = await model("faces", got);
  const scale = FACE_SIDE / Math.max(photo.width, photo.height);
  const width = Math.max(1, Math.round(photo.width * scale));
  const height = Math.max(1, Math.round(photo.height * scale));
  return readFaces(vision.run(planes(photo, width, height, FACE_SIDE, true, 1, 0), FACE_SIDE, FACE_SIDE), width, height);
}

async function maskOf(photo: ImageBitmap, subject: Exclude<Subject, "auto">, light: boolean, got: (part: number) => void): Promise<Mask> {
  const vision = await model(subject, got);
  let width: number;
  let height: number;
  if (subject === "person") {
    // The short side at 512 is what it learned with; very long photos would take too much memory.
    const scale = Math.min(512 / Math.min(photo.width, photo.height), 1024 / Math.max(photo.width, photo.height));
    width = Math.max(32, Math.round((photo.width * scale) / 32) * 32);
    height = Math.max(32, Math.round((photo.height * scale) / 32) * 32);
  } else width = height = light ? 640 : 768;
  const pixels = subject === "person" ? planes(photo, width, height) : planes(photo, width, height, 0, false, 1 / 255, -0.5);
  const made = vision.run(pixels, width, height);
  return tidy({ width, height, alpha: Uint8Array.from(made, (value) => Math.min(255, Math.max(0, Math.round(value * 255)))) });
}

async function portraitOf(photo: ImageBitmap, got: (part: number) => void): Promise<Portrait> {
  const found = await facesOf(photo, got);
  const main = [...found].sort((a, b) => b.box.height - a.box.height)[0];
  let part: Crop = { x: 0, y: 0, width: 1, height: 1 };
  if (main) {
    // Room for hair and shoulders in any document, without carrying the rest of a large photo.
    const tall = main.box.height * photo.height;
    const left = Math.max(0, main.nose.x * photo.width - tall * 2.6);
    const top = Math.max(0, main.nose.y * photo.height - tall * 2.6);
    const right = Math.min(photo.width, main.nose.x * photo.width + tall * 2.6);
    const bottom = Math.min(photo.height, main.nose.y * photo.height + tall * 3.4);
    part = { x: left / photo.width, y: top / photo.height, width: (right - left) / photo.width, height: (bottom - top) / photo.height };
  }
  const width = part.width * photo.width;
  const height = part.height * photo.height;
  const scale = Math.min(1, 2600 / Math.max(width, height));
  const area = await createImageBitmap(photo, Math.round(part.x * photo.width), Math.round(part.y * photo.height), Math.max(1, Math.round(width)), Math.max(1, Math.round(height)), {
    resizeWidth: Math.max(1, Math.round(width * scale)),
    resizeHeight: Math.max(1, Math.round(height * scale)),
    resizeQuality: "high",
  });
  const move = ({ x, y }: { x: number; y: number }) => ({ x: (x - part.x) / part.width, y: (y - part.y) / part.height });
  const faces = found.map((face): Face => ({
    ...face,
    box: { ...move(face.box), width: face.box.width / part.width, height: face.box.height / part.height },
    eyes: [move(face.eyes[0]), move(face.eyes[1])],
    nose: move(face.nose),
    mouth: [move(face.mouth[0]), move(face.mouth[1])],
  }));
  return { photo: area, faces, part, mask: main ? await maskOf(area, "person", false, got) : null };
}

async function run(ask: Ask): Promise<Answer> {
  const { id } = ask;
  let photo: ImageBitmap;
  try {
    photo = await openPhoto(ask.file);
  } catch {
    return { id, error: "open" };
  }
  let told = -1;
  const got = (part: number) => {
    const now = Math.floor(part * 100);
    if (now !== told) self.postMessage({ id, got: (told = now) } satisfies Answer);
  };
  try {
    if (ask.job === "faces") return { id, faces: await facesOf(photo, got) };
    if (ask.job === "portrait") return { id, portrait: await portraitOf(photo, got) };
    let { subject } = ask;
    if (subject === "auto") {
      const faces = await facesOf(photo, () => {});
      subject = faces.some((face) => face.box.height > 0.07) ? "person" : "thing";
    }
    return { id, mask: await maskOf(photo, subject, ask.light, got) };
  } catch (error) {
    console.error(error);
    return { id, error: error instanceof NetError ? "net" : "run" };
  } finally {
    photo.close();
  }
}

/** One at a time: each job needs a lot of memory. */
let line = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Ask>) => {
  line = line.then(async () => {
    const answer = await run(data);
    self.postMessage(answer, { transfer: "portrait" in answer ? [answer.portrait.photo] : [] });
  });
};
