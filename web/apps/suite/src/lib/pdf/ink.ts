import type { Mark, Rect } from "./plan";
import type { PageSize } from "./view";

/** What Holi writes on the pages: numbers, watermarks and the words read in a scan. */
export interface Line {
  text: string;
  /** Turn of the page when this was placed. */
  turn: number;
  /** Where it starts, in fractions of the page as it is seen; `y` is the foot of the letters. */
  x: number;
  y: number;
  /** Points. */
  size: number;
  /** Stretched to this many points; 0 leaves it as it is. */
  width: number;
  /** Counterclockwise degrees. */
  angle: number;
  /** Part of the line that lies left of its place: 0, 0.5 or 1. */
  anchor: number;
  color: readonly [number, number, number];
  alpha: number;
  bold: boolean;
  /** Only for searching and copying. */
  hidden: boolean;
}
export const packLine = ({ turn, x, y, size, width, angle, anchor, color, alpha, bold, hidden }: Line): Float32Array =>
  Float32Array.of(turn, x, y, size, width, angle, anchor, ...color, alpha, Number(bold), Number(hidden));

/** A mark that hides what is under it. The page is turned into a picture without that part. */
export const COVER = "cover";
/** The picture of a watermark, among those placed by hand. */
export const WATER = "water";

const WIN = /^[\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;
/** Whether the letters every PDF reader carries are enough for this text. */
export const plainLetters = (text: string): boolean => WIN.test(text);

const BASE: Omit<Line, "text" | "turn" | "x" | "y" | "size"> = { width: 0, angle: 0, anchor: 0, color: [0, 0, 0], alpha: 1, bold: false, hidden: false };

/* ---------- page numbers ---------- */
export type Corner = "tl" | "tc" | "tr" | "bl" | "bc" | "br";
export interface Numbers {
  form: "one" | "of" | "page";
  corner: Corner;
  size: number;
  /** First page that carries a number, counting from 1. */
  from: number;
  /** The number it carries. */
  first: number;
}
export const NUMBERS: Numbers = { form: "one", corner: "bc", size: 11, from: 1, first: 1 };
export function numberLine({ form, corner, size, from, first }: Numbers, at: number, total: number, page: PageSize, turn: number, say: (number: number, last: number) => string): Line | null {
  const number = at + 1 - from + first;
  if (at + 1 < from) return null;
  const last = total - from + first;
  const text = { one: String(number), of: `${number} / ${last}`, page: say(number, last) }[form];
  const side = Math.min(36, page.width * 0.08);
  const edge = Math.min(28, page.height * 0.05);
  const anchor = { l: 0, c: 0.5, r: 1 }[corner[1] as "l" | "c" | "r"];
  return {
    ...BASE, text, turn, size, anchor, color: [0.13, 0.12, 0.17],
    x: (side + anchor * (page.width - side * 2)) / page.width,
    y: (corner[0] === "t" ? edge + size * 0.72 : page.height - edge) / page.height,
  };
}

/* ---------- watermark ---------- */
export type Tint = "gray" | "red" | "blue" | "black";
export const TINTS: Record<Tint, readonly [number, number, number]> = { gray: [0.42, 0.42, 0.46], red: [0.8, 0.12, 0.1], blue: [0.1, 0.25, 0.7], black: [0, 0, 0] };
export interface Water {
  text: string;
  /** A logo in place of the text. */
  art: string | null;
  lay: "slant" | "tile" | "flat";
  tint: Tint;
  /** Percent. */
  alpha: number;
  /** Percent of the largest that fits. */
  size: number;
}
export const WATER_START: Water = { text: "", art: null, lay: "slant", tint: "gray", alpha: 25, size: 75 };

/** Centers of the repeated copies, in points, on rows that lean like the text. */
function spots(page: PageSize, across: number, down: number, angle: number): [number, number][] {
  const lean = (angle * Math.PI) / 180;
  const reach = Math.hypot(page.width, page.height) / 2;
  const found: [number, number][] = [];
  const [columns, rows] = [Math.ceil(reach / across) + 1, Math.ceil(reach / down) + 1];
  for (let row = -rows; row <= rows; row++) {
    for (let column = -columns; column <= columns; column++) {
      const along = (column + (row % 2 ? 0.5 : 0)) * across;
      const x = page.width / 2 + along * Math.cos(lean) + row * down * Math.sin(lean);
      const y = page.height / 2 - along * Math.sin(lean) + row * down * Math.cos(lean);
      if (x > -across * 0.4 && y > -across * 0.4 && x < page.width + across * 0.4 && y < page.height + across * 0.4) found.push([x, y]);
    }
  }
  return found;
}
/** `measure` gives the width of a text in bold letters of one point. */
export function waterLines({ text, lay, tint, alpha, size }: Water, page: PageSize, turn: number, measure: (text: string) => number): Line[] {
  const natural = measure(text);
  if (!text.trim() || !(natural > 0)) return [];
  const part = size / 100;
  const angle = lay === "slant" ? (Math.atan2(page.height, page.width) * 180) / Math.PI : lay === "tile" ? 30 : 0;
  const least = Math.min(page.width, page.height);
  const room = lay === "slant" ? Math.hypot(page.width, page.height) * 0.86 : lay === "tile" ? least * 0.62 : page.width * 0.9;
  const letters = Math.min((room / natural) * part, least * (lay === "tile" ? 0.09 : 0.3) * part);
  const width = letters * natural;
  const lean = (angle * Math.PI) / 180;
  const at = ([x, y]: [number, number]): Line => ({
    ...BASE, text, turn, size: letters, width, angle, anchor: 0.5, color: TINTS[tint], alpha: alpha / 100, bold: true,
    // Its middle, not its foot, goes on the spot.
    x: (x + Math.sin(lean) * letters * 0.35) / page.width,
    y: (y + Math.cos(lean) * letters * 0.35) / page.height,
  });
  if (lay !== "tile") return [at([page.width / 2, page.height / 2])];
  return spots(page, width + letters * 3, letters * 4.5, angle).map(at);
}
/** The same for a picture that is `shape` times as wide as it is tall. */
export function waterMarks({ lay, size }: Water, page: PageSize, turn: number, shape: number): Mark[] {
  const part = size / 100;
  const least = Math.min(page.width, page.height);
  const width = (lay === "tile" ? Math.min(least * 0.3, least * 0.3 * Math.sqrt(shape)) : Math.min(page.width * 0.85, page.height * 0.85 * shape)) * part;
  const height = width / shape;
  const centers: [number, number][] = lay === "tile" ? spots(page, width * 1.7, height + width * 0.6, 0) : [[page.width / 2, page.height / 2]];
  return centers.map(([x, y], at) => ({
    id: `${WATER}${at}`, art: WATER, turn,
    x: (x - width / 2) / page.width, y: (y - height / 2) / page.height, width: width / page.width, height: height / page.height,
  }));
}

/* ---------- words read in a scan ---------- */
export interface Reading {
  /** Turn of the page when it was read. */
  turn: number;
  page: PageSize;
  text: string;
  words: (Rect & { text: string })[];
}
export const hiddenLines = ({ turn, page, words }: Reading): Line[] =>
  words.map(({ text, x, y, width, height }) => ({ ...BASE, text, turn, x, y: y + height * 0.8, size: Math.max(2, height * page.height), width: width * page.width, hidden: true }));
