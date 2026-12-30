import { openPhoto } from "./open";

/** Decoding a HEIC takes about a second, so pages ask this worker for it. */
self.onmessage = async ({ data }: MessageEvent<{ id: number; file: Blob }>) => {
  try {
    const photo = await openPhoto(data.file);
    self.postMessage({ id: data.id, photo }, { transfer: [photo] });
  } catch (error) {
    console.error(error);
    self.postMessage({ id: data.id });
  }
};
