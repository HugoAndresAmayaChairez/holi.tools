import type { Art } from "../../lib/pdf/engine";
import { store } from "../ui";

/** Signatures, texts and ticks: pictures with a clear background. */
export interface Drawn {
  id: string;
  kind: "sign" | "text" | "tick";
  canvas: HTMLCanvasElement;
  url: string;
  text?: string;
  /** Lines of a text, to keep the letters the same size while it is edited. */
  lines: number;
  born: number;
}
export const arts = new Map<string, Drawn>();

export function keep(canvas: HTMLCanvasElement, kind: Drawn["kind"], text?: string): Drawn {
  const made: Drawn = { id: crypto.randomUUID(), kind, canvas, url: canvas.toDataURL("image/png"), text, lines: text?.split("\n").length ?? 1, born: Date.now() };
  arts.set(made.id, made);
  return made;
}
/** Let go of pictures that nothing uses: writing a text makes one per letter. */
export function dropArts(inUse: Set<string>): void {
  for (const [id, { born }] of arts) if (!inUse.has(id) && !signs.includes(id) && Date.now() - born > 5000) arts.delete(id);
}
export function pixelsOf(id: string): Art | null {
  const canvas = arts.get(id)?.canvas;
  const pixels = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);
  return pixels ? { width: pixels.width, height: pixels.height, data: pixels.data } : null;
}
const blank = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
};

/** Cut away the empty border. Null when nothing was drawn. */
export function trim(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const { width, height } = canvas;
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return null;
  const made = blank(right - left + 9, bottom - top + 9);
  made.getContext("2d")!.drawImage(canvas, 4 - left, 4 - top);
  return made;
}

const LETTER = 72;
export function writeText(text: string, color: string): Drawn {
  const font = `500 ${LETTER}px "Onest Variable", Onest, system-ui, sans-serif`;
  const lines = text.split("\n");
  const ruler = blank(1, 1).getContext("2d")!;
  ruler.font = font;
  const canvas = blank(Math.max(...lines.map((line) => ruler.measureText(line).width), LETTER / 2) + 12, lines.length * LETTER * 1.25);
  const pen = canvas.getContext("2d")!;
  pen.font = font;
  pen.fillStyle = color;
  pen.textBaseline = "middle";
  lines.forEach((line, at) => pen.fillText(line, 6, (at + 0.52) * LETTER * 1.25));
  return keep(canvas, "text", text);
}
export function writeName(name: string, font: string, color: string): HTMLCanvasElement | null {
  const face = `220px ${font}`;
  const ruler = blank(1, 1).getContext("2d")!;
  ruler.font = face;
  const canvas = blank(Math.min(4000, ruler.measureText(name).width + 260), 560);
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.font = face;
  pen.fillStyle = color;
  pen.textBaseline = "middle";
  pen.fillText(name, 130, 280);
  return trim(canvas);
}
export function drawTick(color: string): Drawn {
  const canvas = blank(160, 160);
  const pen = canvas.getContext("2d")!;
  pen.strokeStyle = color;
  pen.lineWidth = 22;
  pen.lineCap = pen.lineJoin = "round";
  pen.stroke(new Path2D("M22 86 62 126 138 36"));
  return keep(canvas, "tick");
}

/** A photo of a signature on paper, without the paper and its shadows. */
export async function liftInk(file: Blob): Promise<HTMLCanvasElement | null> {
  const { askPhoto } = await import("../../lib/image/ask");
  const photo = await askPhoto(file);
  const scale = Math.min(1, 1400 / Math.max(photo.width, photo.height));
  const canvas = blank(photo.width * scale, photo.height * scale);
  const { width, height } = canvas;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(photo, 0, 0, width, height);
  photo.close();
  const image = pen.getImageData(0, 0, width, height);
  const { data } = image;
  let clear = 0;
  for (let at = 3; at < data.length; at += 4) if (data[at] < 128) clear++;
  if (clear > (width * height) / 20) return trim(canvas);

  // The paper around each point: the brightest part of its neighbourhood, smoothed.
  const cell = Math.max(8, Math.round(Math.max(width, height) / 40));
  const small = blank(width / cell, height / cell);
  const paper = small.getContext("2d")!;
  const map = paper.createImageData(small.width, small.height);
  for (let row = 0; row < small.height; row++) {
    for (let column = 0; column < small.width; column++) {
      let most = 0;
      for (let y = Math.max(0, (row - 1) * cell); y < Math.min(height, (row + 2) * cell); y += 2) {
        for (let x = Math.max(0, (column - 1) * cell); x < Math.min(width, (column + 2) * cell); x += 2) {
          const at = (y * width + x) * 4;
          most = Math.max(most, data[at] * 0.3 + data[at + 1] * 0.59 + data[at + 2] * 0.11);
        }
      }
      map.data.set([most, most, most, 255], (row * small.width + column) * 4);
    }
  }
  paper.putImageData(map, 0, 0);
  const wide = blank(width, height);
  const wash = wide.getContext("2d", { willReadFrequently: true })!;
  wash.imageSmoothingQuality = "high";
  wash.drawImage(small, 0, 0, width, height);
  const light = wash.getImageData(0, 0, width, height).data;
  for (let at = 0; at < data.length; at += 4) {
    const ink = 1 - (data[at] * 0.3 + data[at + 1] * 0.59 + data[at + 2] * 0.11) / Math.max(40, light[at]);
    data[at + 3] = Math.round(Math.max(0, Math.min(1, (ink - 0.16) / 0.3)) * 255);
  }
  pen.putImageData(image, 0, 0);
  return trim(canvas);
}

/* ---------- signatures kept for the next visit, only if asked ---------- */
const KEY = "holi.pdf.signs";
export const signs: string[] = [];
let remember = false;
export const remembers = () => remember;
export function save(): void {
  try {
    if (remember) store.write(KEY, signs.map((id) => arts.get(id)!.url));
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage they last until the page is closed.
  }
}
export function setRemember(on: boolean): void {
  remember = on;
  save();
}
export async function recall(): Promise<void> {
  const saved = store.read<unknown>(KEY);
  if (!Array.isArray(saved)) return;
  remember = true;
  for (const url of saved.slice(0, 8)) {
    if (typeof url !== "string" || !url.startsWith("data:image/png")) continue;
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = blank(image.naturalWidth, image.naturalHeight);
      canvas.getContext("2d")!.drawImage(image, 0, 0);
      signs.push(keep(canvas, "sign").id);
    } catch {
      // A broken one is left out.
    }
  }
}
