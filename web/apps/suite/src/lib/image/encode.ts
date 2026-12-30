import { colorsOf, MIME, type Encoded } from "./plan";

/** Write pixels in a format. Each encoder downloads the first time it is used. */
export async function encode(pixels: ImageData, format: Encoded, quality: number): Promise<Blob> {
  let data: ArrayBuffer | Uint8Array;
  if (format === "jpg") {
    const jpeg = await import("@jsquash/jpeg/encode");
    data = await jpeg.default(pixels, { quality });
  } else if (format === "webp") {
    const webp = await import("@jsquash/webp/encode");
    data = await webp.default(pixels, quality >= 100 ? { lossless: 1, quality: 75, method: 4 } : { quality });
  } else if (format === "avif") {
    const avif = await import("@jsquash/avif/encode");
    data = await avif.default(pixels, quality >= 100 ? { lossless: true, speed: 8 } : { quality, speed: 8 });
  } else {
    const png = await import("@holi/wasm-png");
    await png.default();
    data = png.encode_png(new Uint8Array(pixels.data.buffer), pixels.width, pixels.height, colorsOf(quality));
  }
  return new Blob([data as BlobPart], { type: MIME[format] });
}
