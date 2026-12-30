import { isHeic } from "./heic";

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, (photo?: ImageBitmap) => void>();

/** A photo as pixels, without stopping the page while a HEIC is decoded. */
export async function askPhoto(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (error) {
    if (!(await isHeic(file))) throw error;
  }
  if (!worker) {
    worker = new Worker(new URL("./open.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; photo?: ImageBitmap }>) => {
      waiting.get(data.id)?.(data.photo);
      waiting.delete(data.id);
    };
    worker.onerror = () => {
      waiting.forEach((done) => done());
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++last;
  const photo = await new Promise<ImageBitmap | undefined>((resolve) => {
    waiting.set(id, resolve);
    worker?.postMessage({ id, file });
  });
  if (!photo) throw new Error("Unreadable photo");
  return photo;
}
