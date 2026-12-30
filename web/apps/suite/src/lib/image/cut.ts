import { cutOut, painted, type Mask } from "./matte";
import type { Stroke } from "./plan";

/** Beyond this a cut-out needs more memory than a phone gives a page. */
const MOST = 16e6;

/** The photo without its background, as see-through pixels. */
export function cutPhoto(photo: ImageBitmap, mask: Mask, strokes: Stroke[] = []): ImageBitmap {
  const scale = Math.min(1, Math.sqrt(MOST / (photo.width * photo.height)));
  const paint = (width: number, height: number) => {
    const canvas = new OffscreenCanvas(width, height);
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) throw new Error("No canvas");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(photo, 0, 0, width, height);
    return { canvas, pen, pixels: pen.getImageData(0, 0, width, height) };
  };
  const whole = paint(Math.round(photo.width * scale), Math.round(photo.height * scale));
  const small = paint(mask.width, mask.height);
  cutOut(whole.pixels, small.pixels, painted(mask, strokes));
  whole.pen.putImageData(whole.pixels, 0, 0);
  return whole.canvas.transferToImageBitmap();
}
