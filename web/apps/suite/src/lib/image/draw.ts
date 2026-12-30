import { turned, type Crop, type Edit, type Size } from "./plan";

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
