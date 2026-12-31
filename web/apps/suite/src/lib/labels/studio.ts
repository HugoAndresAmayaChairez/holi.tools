/** Everything a label needs from the browser: letters, codes and pictures, for the screen and for the PDF. */
import { Pdf, type Pixels } from "../chat/pdf";
import { BOLD, DISPLAY, readFace, Typesetter, type Faces } from "../chat/type";
import { openPhoto } from "../image/open";
import { DEFAULT_DESIGN } from "../qr/design";
import { loadEngine, makePaths } from "../qr/engine";
import { plain } from "../tools";
import type { Design, ImageItem, Item, PhotoItem } from "./design";
import { paintLabel, POINT, wordsOf, type Code, type LabelPen, type Problem, type Tools } from "./paint";
import type { Layout } from "./sheets";
import type { Table } from "./table";

const PLAIN = '"Holi Label", system-ui, -apple-system, "Segoe UI", "Noto Sans", sans-serif';
const PICTURES = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';
const fontOf = (size: number, style: number) => (style & DISPLAY ? `800 ${size}px "Holi Title", ${PLAIN}` : `${style & BOLD ? 700 : 400} ${size}px ${PLAIN}`);

let faces: Faces;
let type: Typesetter;
const pad = document.createElement("canvas").getContext("2d")!;
const sizes = new Map<string, number>();
function measure(text: string, style: number): number {
  const key = `${style} ${text}`;
  let width = sizes.get(key);
  if (width === undefined) {
    pad.font = fontOf(100, style);
    width = pad.measureText(text).width / 100;
    if (sizes.size > 50_000) sizes.clear();
    sizes.set(key, width);
  }
  return width;
}
const TITLE_FONT = "/fonts/unbounded-800.ttf";
export async function loadStudio(): Promise<void> {
  const read = async (url: string, family: string, weight: string) => {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error("Font");
    const bytes = await answer.arrayBuffer();
    document.fonts.add(await new FontFace(family, bytes, { weight }).load());
    return readFace(new Uint8Array(bytes));
  };
  const [regular, bold, title] = await Promise.all([
    read("/fonts/onest-400.ttf", "Holi Label", "400"),
    read("/fonts/onest-700.ttf", "Holi Label", "700"),
    read(TITLE_FONT, "Holi Title", "800"),
    loadEngine(TITLE_FONT),
  ]);
  faces = [regular, bold, title];
  type = new Typesetter(faces, measure);
}

/* ---------- codes ---------- */
const LOOK = { ...DEFAULT_DESIGN, body: "square", frame: "square", ball: "square", logo: "" };
const codes = new Map<string, Code | null>();
function codeOf(text: string): Code | null {
  let code = codes.get(text);
  if (code === undefined) {
    code = makePaths(text, LOOK);
    if (codes.size > 3000) codes.clear();
    codes.set(text, code);
  }
  return code;
}

/* ---------- pictures ---------- */
const photos = new Map<string, File>();
/** "Fotos/Ana López.JPG" and "ana lopez" are the same photo. */
const nameOf = (text: string) => plain(text.replace(/^.*[\\/]/, "").replace(/\.(jpe?g|png|webp|heic|heif|avif|gif|bmp)$/i, "")).replace(/[\s_-]+/g, " ");
export function addPhotos(files: File[]): void {
  for (const file of files) photos.set(nameOf(file.name), file);
  shown.forEach((picture) => picture.close());
  shown.clear();
  broken.clear();
}
export const photoCount = (): number => photos.size;
function photoOf(item: PhotoItem, table: Table, row: number, first: number): string {
  if (!photos.size) return "";
  const asked = nameOf(wordsOf(item, table, row, first));
  if (asked && photos.has(asked)) return asked;
  // Without a column of photos, a file named after the person or their number is enough.
  return table.rows[row]?.map(nameOf).find((cell) => cell && photos.has(cell)) ?? "";
}
/** The proportion is part of the name because each picture is cut to its box. */
const keyOf = (item: Item, table: Table, row: number, first: number): string => {
  if (item.kind !== "photo" && item.kind !== "image") return "";
  const ratio = (item.w / item.h).toFixed(3);
  if (item.kind === "image") return `image ${item.fit} ${ratio} ${item.src}`;
  const name = photoOf(item, table, row, first);
  return name && `photo ${ratio} ${name}`;
};
async function draw(item: PhotoItem | ImageItem, name: string, dots: number): Promise<HTMLCanvasElement> {
  const whole = await openPhoto(item.kind === "image" ? await (await fetch(item.src)).blob() : photos.get(name)!);
  try {
    const cover = item.kind === "photo" || item.fit === "cover";
    const scale = (cover ? Math.max : Math.min)(item.w / whole.width, item.h / whole.height);
    // Never more pixels than the photo has.
    const wide = Math.max(1, Math.round(Math.min(dots, item.w / scale)));
    const tall = Math.max(1, Math.round((wide * item.h) / item.w));
    const k = (scale * wide) / item.w;
    const canvas = document.createElement("canvas");
    canvas.width = wide;
    canvas.height = tall;
    const pen = canvas.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    const [w, h] = [whole.width * k, whole.height * k];
    // Faces are above the middle of a portrait.
    pen.drawImage(whole, (wide - w) / 2, (tall - h) * (item.kind === "photo" ? 0.3 : 0.5), w, h);
    return canvas;
  } finally {
    whole.close();
  }
}
const shown = new Map<string, ImageBitmap>();
const broken = new Set<string>();
/** Open what a label shows. True when something new arrived. */
export async function preparePictures(design: Design, table: Table, rows: number[], first: number): Promise<boolean> {
  let fresh = false;
  for (const row of rows)
    for (const item of design.items) {
      const key = keyOf(item, table, row, first);
      if (!key || shown.has(key) || broken.has(key)) continue;
      try {
        shown.set(key, await createImageBitmap(await draw(item as PhotoItem | ImageItem, photoOf(item as PhotoItem, table, row, first), 700)));
        fresh = true;
      } catch (error) {
        console.warn(error);
        broken.add(key);
      }
    }
  for (const [key, picture] of shown) {
    if (shown.size <= Math.max(120, rows.length * 3)) break;
    picture.close();
    shown.delete(key);
  }
  return fresh;
}
const toolsFor = (table: Table, first: number): Tools => ({ type, code: codeOf, picture: (item, row) => keyOf(item, table, row, first) });

/* ---------- screen ---------- */
function canvasPen(pen: CanvasRenderingContext2D): LabelPen {
  const write = (x: number, y: number, words: string, size: number, style: number, color: string, width?: number) => {
    pen.font = fontOf(size, style);
    pen.fillStyle = color;
    pen.fillText(words, x, y, width);
  };
  const round = (x: number, y: number, width: number, height: number, radius: number) => {
    pen.beginPath();
    pen.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
  };
  return {
    box(x, y, width, height, radius, fill) {
      round(x, y, width, height, radius);
      pen.fillStyle = fill;
      pen.fill();
    },
    shape() {},
    path(d, x, y, scale, color, evenodd) {
      pen.save();
      pen.translate(x, y);
      pen.scale(scale, scale);
      pen.fillStyle = color;
      pen.fill(new Path2D(d), evenodd ? "evenodd" : "nonzero");
      pen.restore();
    },
    text(x, y, words, size, style, color) {
      // The PDF places letters by their plain width, so the screen does too.
      pen.fontKerning = "none";
      write(x, y, words, size, style, color);
      pen.fontKerning = "auto";
    },
    drawn: (x, y, width, words, size, style, color) => write(x, y, words, size, style, color, width + 0.5),
    emoji(x, y, words, size) {
      pen.font = `${size}px ${PICTURES}`;
      pen.textAlign = "center";
      pen.fillStyle = "#17151f";
      pen.fillText(words, x + size * 0.625, y, size * 1.25);
      pen.textAlign = "left";
    },
    picture(name, x, y, width, height, radius) {
      const image = shown.get(name);
      if (!image) return false;
      pen.save();
      round(x, y, width, height, radius);
      pen.clip();
      pen.drawImage(image, x, y, width, height);
      pen.restore();
      return true;
    },
    link() {},
  };
}
/** Size the canvas for sharp lines and leave its units in points. */
function begin(canvas: HTMLCanvasElement, width: number, height: number, wide: number): CanvasRenderingContext2D {
  const dots = Math.max(1, Math.round(wide * Math.min(3, devicePixelRatio || 1)));
  canvas.width = dots;
  canvas.height = Math.max(1, Math.round((dots * height) / width));
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.scale(dots / (width * POINT), dots / (width * POINT));
  return pen;
}
export function drawLabel(canvas: HTMLCanvasElement, wide: number, design: Design, table: Table, row: number, first: number): Map<string, Problem> {
  return paintLabel(design, table, row, first, toolsFor(table, first), canvasPen(begin(canvas, design.w, design.h, wide)));
}

export interface Job {
  design: Design;
  table: Table;
  first: number;
  layout: Layout;
  /** Row of each place, in order; null leaves it empty. */
  places: (number | null)[];
  cuts: boolean;
  /** Corners of labels that come already cut, only to show them on screen. */
  round: number;
  /** Correction for printers that pull the paper a little off, in millimetres. */
  move: [x: number, y: number];
}
const CUT = "#a9a4bb";
function paintSheet(job: Job, page: number, tools: Tools, pen: LabelPen): void {
  const { layout, places, design, table, first, cuts, move } = job;
  const used = places.slice(page * layout.perPage, (page + 1) * layout.perPage);
  const [wide, tall] = layout.cell;
  used.forEach((row, at) => {
    if (row === null) return;
    const [x, y] = layout.at(at);
    paintLabel(design, table, row, first, tools, pen, (x + move[0]) * POINT, (y + move[1]) * POINT);
  });
  if (!cuts) return;
  const thin = 0.4;
  const lines = new Set<string>();
  used.forEach((row, at) => {
    if (row === null) return;
    const [x, y] = layout.at(at).map((value, side) => (value + move[side]) * POINT);
    const [w, h] = [wide * POINT, tall * POINT];
    for (const [left, top, long, flat] of [[x, y, w, 1], [x, y + h, w, 1], [x, y, h, 0], [x + w, y, h, 0]]) {
      const key = [left, top, long, flat].map(Math.round).join();
      if (lines.has(key)) continue;
      lines.add(key);
      if (flat) pen.box(left, top - thin / 2, long, thin, 0, CUT);
      else pen.box(left - thin / 2, top, thin, long, 0, CUT);
    }
  });
}
export function drawSheet(canvas: HTMLCanvasElement, wide: number, job: Job, page: number): void {
  const { layout } = job;
  const context = begin(canvas, ...layout.page, wide);
  const pen = canvasPen(context);
  paintSheet(job, page, toolsFor(job.table, job.first), pen);
  if (job.cuts) return;
  // The edge of each label of the sheet, which is not printed.
  context.strokeStyle = "#b9b5c8";
  context.lineWidth = 0.8;
  for (let at = 0; at < layout.perPage; at++) {
    const [x, y] = layout.at(at);
    context.beginPath();
    context.roundRect(x * POINT, y * POINT, layout.cell[0] * POINT, layout.cell[1] * POINT, job.round * POINT);
    context.stroke();
  }
}

/** Rows with something that may not print well, and what it is. */
export function review(design: Design, table: Table, rows: Iterable<number>, first: number): Map<Problem, number[]> {
  const nothing: LabelPen = { box() {}, shape() {}, path() {}, text() {}, drawn() {}, emoji() {}, link() {}, picture: () => true };
  const tools = toolsFor(table, first);
  const found = new Map<Problem, number[]>();
  for (const row of rows)
    for (const problem of new Set(paintLabel(design, table, row, first, tools, nothing).values())) found.set(problem, [...(found.get(problem) ?? []), row]);
  return found;
}

/* ---------- PDF ---------- */
/** Emojis, and letters our fonts do not have, as the browser draws them. */
function stamp(words: string, size: number, style: number, width: number) {
  const canvas = document.createElement("canvas");
  const scale = 300 / 72;
  const emoji = !size;
  canvas.width = emoji ? 200 : Math.max(1, Math.ceil((width + size * 0.4) * scale));
  canvas.height = emoji ? 200 : Math.ceil(size * 1.7 * scale);
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.fillStyle = "#17151f";
  if (emoji) {
    pen.font = `160px ${PICTURES}`;
    pen.textAlign = "center";
    pen.fillText(words, 100, 156, 200);
  } else {
    pen.scale(scale, scale);
    pen.font = fontOf(size, style);
    pen.fillText(words, size * 0.2, size * 1.2, width + 0.5);
  }
  return { pixels: pen.getImageData(0, 0, canvas.width, canvas.height), color: emoji || /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(words), rise: emoji ? 0 : size * 1.2 };
}
async function pixelsOf(canvas: HTMLCanvasElement, keep: boolean): Promise<Pixels> {
  const { width, height } = canvas;
  if (keep) return { rgba: canvas.getContext("2d")!.getImageData(0, 0, width, height).data, width, height };
  const flat = document.createElement("canvas");
  [flat.width, flat.height] = [width, height];
  const pen = flat.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, width, height);
  pen.drawImage(canvas, 0, 0);
  const blob = await new Promise<Blob>((done, fail) => flat.toBlob((made) => (made ? done(made) : fail(new Error("Photo"))), "image/jpeg", 0.9));
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), width, height };
}
export async function makePdf(job: Job, title: string, lang: string, progress: (share: number) => void): Promise<Blob> {
  const { design, table, first, layout, places } = job;
  const display = design.items.some((item) => item.kind === "text" && item.display);
  const pdf = new Pdf(display ? faces : [faces[0], faces[1]], stamp);
  const tools = toolsFor(table, first);
  const pages = Math.max(1, Math.ceil(places.length / layout.perPage));
  let rested = performance.now();
  for (let page = 0; page < pages; page++) {
    for (const row of new Set(places.slice(page * layout.perPage, (page + 1) * layout.perPage))) {
      if (row === null) continue;
      for (const item of design.items) {
        const key = keyOf(item, table, row, first);
        if (!key || pdf.has(key) || broken.has(key)) continue;
        try {
          const canvas = await draw(item as PhotoItem | ImageItem, photoOf(item as PhotoItem, table, row, first), Math.min(2400, (item.w / 25.4) * 300));
          pdf.image(key, await pixelsOf(canvas, item.kind === "image"));
        } catch (error) {
          console.warn(error);
          broken.add(key);
        }
      }
    }
    pdf.page(layout.page[0] * POINT, layout.page[1] * POINT, (pen) => paintSheet(job, page, tools, pen));
    if (performance.now() - rested > 40) {
      progress((page + 1) / pages);
      await new Promise((done) => setTimeout(done));
      rested = performance.now();
    }
  }
  return pdf.finish(title, lang);
}
