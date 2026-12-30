import { drawPhoto } from "./draw";
import { colorsOf, formatOf, MIME, outputOf, underWeight, type Edit, type Encoded, type Settings, type Size } from "./plan";

export interface Job {
  id: string;
  file: Blob;
  edit: Edit;
  settings: Settings;
  /** Also return the untouched pixels at the final size, to compare. */
  before: boolean;
}
export interface Done {
  id: string;
  blob: Blob;
  format: Encoded;
  source: Size;
  size: Size;
  quality: number;
  fits: boolean;
  before?: ImageBitmap;
}
export type Reply = Done | { id: string; error: "open" | "write" };

async function encode(pixels: ImageData, format: Encoded, quality: number): Promise<Blob> {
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

/** The last photo stays decoded: moving a slider asks for it again and again. */
let open: { file: Blob; photo: ImageBitmap } | null = null;

function render(photo: ImageBitmap, edit: Edit, limits: Pick<Settings, "width" | "height">, solid: boolean): OffscreenCanvas {
  const { from, size } = outputOf(photo, edit, limits);
  const canvas = new OffscreenCanvas(size.width, size.height);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("No canvas");
  if (solid) {
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, size.width, size.height);
  }
  drawPhoto(pen, photo, edit, from, size);
  return canvas;
}
const read = (canvas: OffscreenCanvas) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);

async function run({ id, file, edit, settings, before }: Job): Promise<Reply> {
  if (open?.file !== file) {
    open?.photo.close();
    open = null;
    try {
      open = { file, photo: await createImageBitmap(file, { imageOrientation: "from-image" }) };
    } catch {
      return { id, error: "open" };
    }
  }
  const { photo } = open;
  const format = formatOf(settings.format, file.type);
  const solid = format === "jpg";
  const canvas = render(photo, edit, settings, solid);
  const pixels = read(canvas);
  let size: Size = { width: canvas.width, height: canvas.height };
  let made: { blob: Blob; quality: number; fits: boolean };
  if (settings.aim === "weight") {
    const found = await underWeight(settings.weight * 1000, async (quality, scale) => {
      if (scale === 1) return encode(pixels, format, quality);
      const limits = { width: Math.max(1, Math.round(canvas.width * scale)), height: Math.max(1, Math.round(canvas.height * scale)) };
      return encode(read(render(photo, edit, limits, solid)), format, quality);
    });
    made = { blob: found.made, quality: found.quality, fits: found.fits };
    size = { width: Math.round(canvas.width * found.scale), height: Math.round(canvas.height * found.scale) };
  } else {
    made = { blob: await encode(pixels, format, settings.quality), quality: settings.quality, fits: true };
  }
  return {
    id,
    ...made,
    format,
    size,
    source: { width: photo.width, height: photo.height },
    before: before ? canvas.transferToImageBitmap() : undefined,
  };
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  let reply: Reply;
  try {
    reply = await run(data);
  } catch (error) {
    console.error(error);
    reply = { id: data.id, error: "write" };
  }
  const bitmap = "before" in reply && reply.before ? [reply.before] : [];
  self.postMessage(reply, { transfer: bitmap });
};
