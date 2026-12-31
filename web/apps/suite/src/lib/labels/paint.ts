/** Draws one label on a pen: the canvas of the screen or a page of the PDF, always the same way. */
import type { Pen } from "../chat/paint";
import { BOLD, DISPLAY, type Line, type Typesetter } from "../chat/type";
import { bars } from "./barcode";
import { fillText, INK, type Design, type Item, type TextItem } from "./design";
import type { Table } from "./table";

export const POINT = 72 / 25.4;
/** Letters under this size are hard to read on paper. */
const SMALLEST = 5;
const LEAD = 1.16;
/** Below this, in millimetres, home printers and phones start to fail. */
const DOT = 0.33;
const BAR = 0.19;

export interface LabelPen extends Pen {
  /** A path made of `size` units per side, placed in points. */
  path(d: string, x: number, y: number, scale: number, color: string, evenodd?: boolean): void;
}
export interface Code {
  size: number;
  body: string;
  frame: string;
  ball: string;
}
export interface Tools {
  type: Typesetter;
  /** Null when the text is too long for a code. */
  code(text: string): Code | null;
  /** Name under which the pen knows the picture of an item, or empty when there is none. */
  picture(item: Item, row: number): string;
}
export type Problem = "small" | "tiny" | "long" | "letters" | "photo";

export interface Fitted {
  lines: Line[];
  size: number;
  small: boolean;
}
/** The largest letters, up to the size asked for, that fit in the box without cutting a word. */
export function fit(type: Typesetter, text: string, item: TextItem): Fitted {
  const style = (item.bold ? BOLD : 0) | (item.display ? DISPLAY : 0);
  const [wide, tall] = [item.w * POINT, item.h * POINT];
  const words = text.split(/\s+/);
  const longest = Math.max(0.01, ...words.map((word) => type.full(word, style)));
  const most = item.size;
  const least = Math.min(most, SMALLEST);
  const at = (size: number) => type.lines(text, wide / size + 1e-6, style);
  const fits = (size: number) => longest * size <= wide && at(size).length * size * LEAD <= tall + size * 0.1;
  if (fits(most)) return { lines: at(most), size: most, small: false };
  let [low, high] = [least, most];
  if (!fits(low)) {
    // Past the smallest readable size it keeps going down, so nothing is lost, and says so.
    [low, high] = [0.5, least];
    for (let step = 0; step < 9; step++) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
    return { lines: at(low), size: low, small: true };
  }
  for (let step = 0; step < 9; step++) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return { lines: at(low), size: low, small: false };
}

export const wordsOf = (item: Item, table: Table, row: number, first: number): string => {
  if (!("text" in item)) return "";
  const text = fillText(item.text, table, row, first);
  return item.kind === "text" && item.upper ? text.toLocaleUpperCase() : text;
};

/** `x` and `y` are the corner of the label in points. Returns what may not print well. */
export function paintLabel(design: Design, table: Table, row: number, first: number, tools: Tools, pen: LabelPen, x = 0, y = 0): Map<string, Problem> {
  const { type } = tools;
  const problems = new Map<string, Problem>();
  if (design.back !== "#ffffff") pen.box(x, y, design.w * POINT, design.h * POINT, 0, design.back);
  for (const item of design.items) {
    const [left, top, wide, tall] = [x + item.x * POINT, y + item.y * POINT, item.w * POINT, item.h * POINT];
    if (item.kind === "box") {
      pen.box(left, top, wide, tall, (item.round / 50) * (Math.min(wide, tall) / 2), item.color);
      continue;
    }
    if (item.kind === "photo" || item.kind === "image") {
      const name = tools.picture(item, row);
      const radius = item.kind === "photo" ? (item.round / 50) * (Math.min(wide, tall) / 2) : 0;
      if (name && pen.picture(name, left, top, wide, tall, radius)) continue;
      if (item.kind === "photo") {
        // An empty place, light enough to glue a photo on it.
        pen.box(left, top, wide, tall, radius, "#e9e7f0");
        problems.set(item.id, "photo");
      }
      continue;
    }
    const text = wordsOf(item, table, row, first);
    if (!text) continue;
    if (item.kind === "text") {
      const { lines, size, small } = fit(type, text, item);
      if (small) problems.set(item.id, "small");
      const step = size * LEAD;
      const block = lines.length * step;
      const start = top + (item.valign === "top" ? 0 : item.valign === "middle" ? (tall - block) / 2 : tall - block);
      lines.forEach((line, at) => {
        const free = wide - line.width * size;
        const from = left + (item.align === "left" ? 0 : item.align === "center" ? free / 2 : free);
        const base = start + at * step + step / 2 + size * 0.35;
        for (const run of line.runs) {
          const place = from + run.x * size;
          if (run.kind === "emoji") pen.emoji(place, base, run.text, size);
          else if (run.kind === "drawn") pen.drawn(place, base, run.width * size, run.text, size, run.style, item.color);
          else pen.text(place, base, run.text, size, run.style, item.color);
        }
      });
      continue;
    }
    if (item.kind === "qr") {
      const code = tools.code(text);
      const side = Math.min(wide, tall);
      const [at, down] = [left + (wide - side) / 2, top + (tall - side) / 2];
      if (!code) {
        problems.set(item.id, "long");
        continue;
      }
      // The white edge is part of the code: without it, many phones do not see it.
      const unit = side / (code.size + 8);
      pen.box(at, down, side, side, 0, "#ffffff");
      const [cx, cy] = [at + unit * 4, down + unit * 4];
      pen.path(code.body, cx, cy, unit, item.color);
      pen.path(code.frame, cx, cy, unit, item.color, true);
      pen.path(code.ball, cx, cy, unit, item.color);
      if (unit / POINT < DOT) problems.set(item.id, "tiny");
      continue;
    }
    const made = bars(text);
    if (!made) {
      problems.set(item.id, "letters");
      continue;
    }
    const unit = wide / (made.size + 20);
    pen.box(left, top, wide, tall, 0, "#ffffff");
    let place = 10;
    let d = "";
    made.widths.forEach((width, at) => {
      if (at % 2 === 0) d += `M${place} 0H${place + width}V1H${place}Z`;
      place += width;
    });
    // One path for every bar: drawn one by one, thin lines may show between them.
    const height = tall / unit;
    pen.path(d.replace(/V1/g, `V${Math.round(height * 1000) / 1000}`), left, top, unit, item.color);
    if (unit / POINT < BAR) problems.set(item.id, "tiny");
  }
  return problems;
}
export { INK };
