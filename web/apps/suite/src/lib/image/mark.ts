/** A watermark over every photo in the list. */
export interface Mark {
  kind: "none" | "text" | "logo";
  text: string;
  /** Repeat it across the whole photo, or put it once. */
  tile: boolean;
  /** One of nine places, row by row. */
  place: number;
  /** 1 to 100. */
  size: number;
  strength: number;
  color: string;
}
export const NO_MARK: Mark = { kind: "none", text: "", tile: false, place: 8, size: 25, strength: 70, color: "#ffffff" };

export interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Size of one mark on a photo. Text is measured by its height, a logo by its side. */
export function markSize(photo: { width: number; height: number }, art: { width: number; height: number }, mark: Pick<Mark, "kind" | "size" | "tile">): { width: number; height: number } {
  const side = Math.min(photo.width, photo.height);
  const share = (mark.size / 100) * (mark.kind === "text" ? 0.3 : 0.9);
  const height = mark.kind === "text" ? side * share : (side * share * art.height) / Math.max(art.width, art.height);
  const scale = Math.min(height / art.height, (photo.width * (mark.tile ? 0.7 : 0.94)) / art.width, (photo.height * 0.94) / art.height);
  return { width: art.width * scale, height: art.height * scale };
}
/** Where each mark goes. A repeated one is measured on a sheet turned around the centre of the photo. */
export function spots(photo: { width: number; height: number }, one: { width: number; height: number }, mark: Pick<Mark, "tile" | "place">): Spot[] {
  if (!mark.tile) {
    const gap = Math.min(photo.width, photo.height) * 0.03;
    const at = (index: number, room: number, size: number) => (index === 0 ? gap : index === 1 ? (room - size) / 2 : room - size - gap);
    return [{ ...one, x: at(mark.place % 3, photo.width, one.width), y: at(Math.floor(mark.place / 3), photo.height, one.height) }];
  }
  const reach = Math.hypot(photo.width, photo.height) / 2;
  const stepX = one.width + Math.max(one.height * 1.6, one.width * 0.2);
  const stepY = one.height * 2.6;
  const out: Spot[] = [];
  const rows = Math.ceil(reach / stepY);
  const columns = Math.ceil(reach / stepX) + 1;
  for (let row = -rows; row <= rows; row++) {
    for (let column = -columns; column <= columns; column++) {
      out.push({ ...one, x: (column + (row % 2 ? 0.5 : 0)) * stepX - one.width / 2, y: row * stepY - one.height / 2 });
    }
  }
  return out;
}

/** Text as a picture, so that every photo and the preview use the same letters. */
export async function textArt(text: string, color: string): Promise<ImageBitmap | null> {
  const words = text.trim();
  if (!words) return null;
  const font = `700 160px "Onest Variable", system-ui, sans-serif`;
  await document.fonts.load(font, words).catch(() => []);
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d")!;
  pen.font = font;
  const room = Math.ceil(pen.measureText(words).width) + 40;
  const scale = Math.min(1, 4000 / room);
  canvas.width = Math.ceil(room * scale);
  canvas.height = Math.ceil(210 * scale);
  pen.scale(scale, scale);
  pen.font = font;
  pen.textBaseline = "middle";
  pen.lineJoin = "round";
  // A thin edge of the opposite tone keeps it readable over any photo.
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  pen.strokeStyle = red * 0.299 + green * 0.587 + blue * 0.114 > 140 ? "#00000066" : "#ffffff66";
  pen.lineWidth = 7;
  pen.strokeText(words, 20, 108);
  pen.fillStyle = color;
  pen.fillText(words, 20, 108);
  return createImageBitmap(canvas);
}
