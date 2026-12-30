import { paint, toBlob } from "./export";
import type { Scene } from "./scene";

/** Raised when the reader itself is unavailable, not when a picture has no code. */
export class ReaderError extends Error {}

type Reply = { id: number; text: string | null; failed: boolean };
let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, { resolve(text: string | null): void; reject(error: Error): void }>();

function start(): Worker {
  const made = new Worker(new URL("./reader.worker.ts", import.meta.url), { type: "module" });
  made.onmessage = ({ data }: MessageEvent<Reply>) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.failed) job?.reject(new ReaderError("Reader"));
    else job?.resolve(data.text);
  };
  made.onerror = () => {
    for (const job of waiting.values()) job.reject(new ReaderError("Reader"));
    waiting.clear();
    made.terminate();
    worker = null;
  };
  return made;
}

/** Text of the code in a PNG or JPEG, or null when none can be read. */
export async function readImage(blob: Blob): Promise<string | null> {
  const bytes = await blob.arrayBuffer();
  worker ??= start();
  const id = ++last;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker?.postMessage({ id, bytes }, [bytes]);
  });
}

/** Read a scene the way a camera would see it, on white and at two sizes. */
export async function readScene(scene: Scene, expected: string): Promise<boolean> {
  for (const width of [420, 760]) {
    const text = await readImage(await toBlob(await paint(scene, width, "#ffffff"), "image/png"));
    if (text?.replace(/\r\n/g, "\n") !== expected.replace(/\r\n/g, "\n")) return false;
  }
  return true;
}

/** Any picture the browser can open, redrawn as a PNG the reader accepts. */
export async function readFile(file: Blob): Promise<string | null> {
  const picture = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");
  if (!pen) throw new ReaderError("Canvas");
  // A large photo is tried small first, which is faster and hides noise.
  for (const limit of [1000, 2200]) {
    const scale = Math.min(1, limit / Math.max(picture.width, picture.height));
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    pen.fillStyle = "#ffffff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const text = await readImage(await toBlob(canvas, "image/png"));
    if (text) return text;
    if (scale === 1) break;
  }
  return null;
}
