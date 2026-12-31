/** Letters on a canvas and inside a PDF, shared by the workers that draw pages. */
import type { Pen } from "./paint";
import { BOLD, ITALIC, readFace, Typesetter, type Face } from "./type";

const FAMILY = '"Holi Chat", system-ui, -apple-system, "Segoe UI", "Noto Sans", sans-serif';
const PICTURES = '"Holi Flags", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';
const canvasFont = (size: number, style: number) => `${style & ITALIC ? "italic " : ""}${style & BOLD ? 700 : 400} ${size}px ${FAMILY}`;
export const fonts = (globalThis as unknown as { fonts?: FontFaceSet }).fonts;

export let type: Typesetter;
export let faces: [Face, Face];
const pad = new OffscreenCanvas(1, 1).getContext("2d")!;
const sizes = new Map<string, number>();
function measure(text: string, style: number): number {
  const key = `${style & 3}${text}`;
  let width = sizes.get(key);
  if (width === undefined) {
    pad.font = canvasFont(100, style);
    width = pad.measureText(text).width / 100;
    if (sizes.size > 200_000) sizes.clear();
    sizes.set(key, width);
  }
  return width;
}
export async function loadFonts(): Promise<void> {
  if (type) return;
  const read = async (weight: number) => {
    const answer = await fetch(`/fonts/onest-${weight}.ttf`);
    if (!answer.ok) throw new Error("Font");
    const bytes = await answer.arrayBuffer();
    fonts?.add(await new FontFace("Holi Chat", bytes, { weight: String(weight) }).load());
    return readFace(new Uint8Array(bytes));
  };
  faces = await Promise.all([read(400), read(700)]);
  type = new Typesetter(faces, measure);
}
/** Draws a page for the screen with the same pen that writes the PDF. */
export function canvasPen(pen: OffscreenCanvasRenderingContext2D, pictures: Map<string, ImageBitmap | null>): Pen {
  const write = (x: number, y: number, words: string, size: number, style: number, color: string, width?: number) => {
    pen.font = canvasFont(size, style);
    pen.fillStyle = color;
    pen.fillText(words, x, y, width);
  };
  return {
    box(x, y, width, height, radius, fill, edge) {
      pen.beginPath();
      pen.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
      pen.fillStyle = fill;
      pen.fill();
      if (!edge) return;
      pen.strokeStyle = edge;
      pen.lineWidth = 0.6;
      pen.stroke();
    },
    shape(points, fill) {
      pen.beginPath();
      points.forEach(([x, y]) => pen.lineTo(x, y));
      pen.fillStyle = fill;
      pen.fill();
    },
    text(x, y, words, size, style, color) {
      pen.fontKerning = "none";
      write(x, y, words, size, style, color);
      pen.fontKerning = "auto";
    },
    drawn(x, y, width, words, size, style, color) {
      write(x, y, words, size, style, color, width + 0.5);
    },
    emoji(x, y, words, size) {
      pen.font = `${size}px ${PICTURES}`;
      pen.textAlign = "center";
      pen.fillStyle = "#17151f";
      pen.fillText(words, x + size * 0.625, y, size * 1.25);
      pen.textAlign = "left";
    },
    picture(file, x, y, width, height, radius) {
      const image = pictures.get(file);
      if (!image) return false;
      pen.save();
      pen.beginPath();
      pen.roundRect(x, y, width, height, radius);
      pen.clip();
      pen.drawImage(image, x, y, width, height);
      pen.restore();
      return true;
    },
    link() {},
  };
}

/** Emojis, and letters our font does not have, as the browser draws them. */
export function stamp(words: string, size: number, style: number, width: number) {
  if (!size) {
    const pen = new OffscreenCanvas(100, 100).getContext("2d", { willReadFrequently: true })!;
    pen.font = `80px ${PICTURES}`;
    pen.textAlign = "center";
    pen.fillStyle = "#17151f";
    pen.fillText(words, 50, 78, 100);
    return { pixels: pen.getImageData(0, 0, 100, 100), color: true, rise: 0 };
  }
  // Three dots per point: about 216 per inch.
  const scale = 3;
  const wide = Math.max(1, Math.ceil((width + size * 0.4) * scale));
  const tall = Math.ceil(size * 1.7 * scale);
  const pen = new OffscreenCanvas(wide, tall).getContext("2d", { willReadFrequently: true })!;
  pen.scale(scale, scale);
  pen.font = canvasFont(size, style);
  pen.fillStyle = "#17151f";
  pen.fillText(words, size * 0.2, size * 1.2, width + 0.5);
  return { pixels: pen.getImageData(0, 0, wide, tall), color: /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(words), rise: size * 1.2 };
}
