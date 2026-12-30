import { markSize, spots, type Mark } from "./mark";
import { turned, type CoverStyle, type Crop, type Edit, type Size } from "./plan";

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draw a part of the turned and mirrored photo so that it fills `size`. */
export function drawPhoto(pen: Pen, photo: ImageBitmap, edit: Pick<Edit, "turn" | "mirror">, from: Crop, size: Size): void {
  const whole = turned(photo, edit.turn);
  pen.save();
  pen.imageSmoothingEnabled = true;
  pen.imageSmoothingQuality = "high";
  pen.scale(size.width / from.width, size.height / from.height);
  pen.translate(-from.x, -from.y);
  if (edit.mirror) {
    pen.translate(whole.width, 0);
    pen.scale(-1, 1);
  }
  if (edit.turn === 1) pen.translate(whole.width, 0);
  if (edit.turn === 2) pen.translate(whole.width, whole.height);
  if (edit.turn === 3) pen.translate(0, whole.height);
  pen.rotate((edit.turn * Math.PI) / 2);
  pen.drawImage(photo, 0, 0);
  pen.restore();
}

/** Hide parts of what is already drawn. `covers` are measured from 0 to 1 on the turned photo. */
export function drawCovers(pen: Pen, covers: Crop[], style: CoverStyle, whole: Size, from: Crop, size: Size): void {
  for (const cover of covers) {
    const left = Math.max(0, Math.floor(((cover.x * whole.width - from.x) * size.width) / from.width));
    const top = Math.max(0, Math.floor(((cover.y * whole.height - from.y) * size.height) / from.height));
    const right = Math.min(size.width, Math.ceil((((cover.x + cover.width) * whole.width - from.x) * size.width) / from.width));
    const bottom = Math.min(size.height, Math.ceil((((cover.y + cover.height) * whole.height - from.y) * size.height) / from.height));
    const width = right - left;
    const height = bottom - top;
    if (width <= 0 || height <= 0) continue;
    pen.save();
    if (style === "solid") {
      pen.fillStyle = "#17151f";
      pen.fillRect(left, top, width, height);
    } else {
      // Only a handful of colours survive, so nothing can be sharpened back.
      const cell = Math.max(width, height) / (style === "pixels" ? 9 : 6);
      const tiny = new OffscreenCanvas(Math.max(2, Math.round(width / cell)), Math.max(2, Math.round(height / cell)));
      const small = tiny.getContext("2d")!;
      small.imageSmoothingQuality = "high";
      small.drawImage(pen.canvas, left, top, width, height, 0, 0, tiny.width, tiny.height);
      pen.imageSmoothingEnabled = style === "blur";
      pen.imageSmoothingQuality = "high";
      // Over a see-through background the tiny copy is see-through too: what it hides has to go first.
      pen.clearRect(left, top, width, height);
      pen.drawImage(tiny, left, top, width, height);
    }
    pen.restore();
  }
}

export function drawMark(pen: Pen, art: ImageBitmap, mark: Mark, size: Size): void {
  const one = markSize(size, art, mark);
  pen.save();
  pen.globalAlpha = mark.strength / 100;
  pen.imageSmoothingEnabled = true;
  pen.imageSmoothingQuality = "high";
  if (mark.tile) {
    pen.translate(size.width / 2, size.height / 2);
    pen.rotate(-Math.PI / 6);
  }
  for (const spot of spots(size, one, mark)) pen.drawImage(art, spot.x, spot.y, spot.width, spot.height);
  pen.restore();
}
