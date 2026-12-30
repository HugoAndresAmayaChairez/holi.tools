import { cutPhoto } from "./cut";
import { drawCovers, drawMark, drawPhoto } from "./draw";
import { encode } from "./encode";
import type { Mark } from "./mark";
import type { Mask } from "./matte";
import { openPhoto } from "./open";
import { outputFormat, outputOf, seen, turned, underWeight, type Edit, type Encoded, type Settings, type Size } from "./plan";

export interface Job {
  id: string;
  file: Blob;
  edit: Edit;
  settings: Settings;
  /** Also return the untouched pixels at the final size, to compare. */
  before: boolean;
  /** What to keep, when the background goes away. */
  mask?: Mask;
  mark?: { art: ImageBitmap; mark: Mark };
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

/** The last photo stays decoded: moving a slider asks for it again and again. */
let open: { file: Blob; photo: ImageBitmap; cut?: { sign: string; photo: ImageBitmap } } | null = null;

function render(photo: ImageBitmap, edit: Edit, limits: Pick<Settings, "width" | "height">, solid: boolean, mark?: Job["mark"]): OffscreenCanvas {
  const { from, size } = outputOf(photo, edit, limits);
  const canvas = new OffscreenCanvas(size.width, size.height);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) throw new Error("No canvas");
  if (solid || edit.cut?.color) {
    pen.fillStyle = edit.cut?.color || "#fff";
    pen.fillRect(0, 0, size.width, size.height);
  }
  drawPhoto(pen, photo, edit, from, size);
  if (edit.covers?.length) drawCovers(pen, edit.covers.map((cover) => seen(cover, edit)), edit.cover ?? "solid", turned(photo, edit.turn), from, size);
  if (mark) drawMark(pen, mark.art, mark.mark, size);
  return canvas;
}
const read = (canvas: OffscreenCanvas) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);

async function run({ id, file, edit, settings, before, mask, mark }: Job): Promise<Reply> {
  if (open?.file !== file) {
    open?.photo.close();
    open?.cut?.photo.close();
    open = null;
    try {
      open = { file, photo: await openPhoto(file) };
    } catch {
      return { id, error: "open" };
    }
  }
  const { photo } = open;
  let base = photo;
  if (edit.cut && mask) {
    const sign = JSON.stringify([edit.cut.subject, edit.cut.strokes]);
    if (open.cut?.sign !== sign) {
      open.cut?.photo.close();
      open.cut = undefined;
      open.cut = { sign, photo: cutPhoto(photo, mask, edit.cut.strokes) };
    }
    base = open.cut.photo;
  }
  const format = outputFormat(settings.format, file.type, edit);
  const solid = format === "jpg";
  const canvas = render(base, edit, settings, solid, mark);
  const pixels = read(canvas);
  let size: Size = { width: canvas.width, height: canvas.height };
  let made: { blob: Blob; quality: number; fits: boolean };
  if (settings.aim === "weight") {
    const found = await underWeight(settings.weight * 1000, async (quality, scale) => {
      if (scale === 1) return encode(pixels, format, quality);
      const limits = { width: Math.max(1, Math.round(canvas.width * scale)), height: Math.max(1, Math.round(canvas.height * scale)) };
      return encode(read(render(base, { ...edit, size: edit.size && limits }, limits, solid, mark)), format, quality);
    });
    made = { blob: found.made, quality: found.quality, fits: found.fits };
    size = { width: Math.round(canvas.width * found.scale), height: Math.round(canvas.height * found.scale) };
  } else {
    // A photo that only became PNG to stay see-through keeps all its colours.
    const quality = format === "png" && settings.format === "same" && file.type !== "image/png" && edit.cut ? 100 : settings.quality;
    made = { blob: await encode(pixels, format, quality), quality, fits: true };
  }
  const { cut, covers, ...plain } = edit;
  const untouched = !cut && !covers?.length && !mark;
  return {
    id,
    ...made,
    format,
    size,
    source: { width: photo.width, height: photo.height },
    before: before ? (untouched ? canvas : render(photo, plain, settings, solid)).transferToImageBitmap() : undefined,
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
