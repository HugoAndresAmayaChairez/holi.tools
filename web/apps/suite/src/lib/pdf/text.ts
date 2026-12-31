import type { Rect } from "./plan";
import type { PageSize } from "./view";

/** A stretch of text with its place on the page, in points from the top left corner. */
export interface Piece {
  text: string;
  /** Where the foot of its first letter is. */
  x: number;
  y: number;
  /** Direction it is read in, of length 1. */
  dx: number;
  dy: number;
  width: number;
  /** Height of its letters. */
  size: number;
  font: string;
  family: string;
  /** The line ends after it. */
  last: boolean;
}
export interface PageText {
  size: PageSize;
  pieces: Piece[];
}
/** Width of some text in a family of letters, in any unit. */
export type Measure = (text: string, family: string) => number;

/** The place of some letters of a piece, in fractions of the page and with a little air. */
export function boxOf(piece: Piece, from: number, to: number, page: PageSize, measure: Measure): Rect {
  const whole = measure(piece.text, piece.family) || 1;
  const part = (at: number) => (measure(piece.text.slice(0, at), piece.family) / whole) * piece.width;
  const air = piece.size * 0.12;
  const [start, end] = [part(from) - air, part(to) + air];
  // Up, seen from the direction of reading.
  const [ux, uy] = [piece.dy, -piece.dx];
  const points = [[start, -0.3], [end, -0.3], [start, 1], [end, 1]].map(([along, up]) => [piece.x + piece.dx * along + ux * up * piece.size, piece.y + piece.dy * along + uy * up * piece.size]);
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const [left, top] = [clamp(Math.min(...xs) / page.width), clamp(Math.min(...ys) / page.height)];
  return { x: left, y: top, width: clamp(Math.max(...xs) / page.width) - left, height: clamp(Math.max(...ys) / page.height) - top };
}

const bare = (letter: string) => letter.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** What to look for: some words, without caring about accents, capitals or how the spaces fall. */
export function wanted(query: string): RegExp | null {
  const words = query.trim().split(/\s+/).map((word) => [...word].map(bare).join("")).filter(Boolean);
  if (!words.length) return null;
  const safe = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
  const digits = words.join("").replace(/[-.()]/g, "");
  // A number is the same with or without spaces and dashes.
  if (/^\d{5,}$/.test(digits)) return new RegExp([...digits].join("[\\s.()-]*"), "g");
  return new RegExp(words.map(safe).join("\\s+"), "g");
}
export type Kind = "mail" | "phone" | "id" | "account";
/** Written over text without accents or capitals. The first group, if any, is not part of what was found. */
export const KINDS: Record<Kind, RegExp> = {
  mail: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  phone: /(^|[^\d-])(?:\+?\d{1,3}[\s.-]?)?\(?\d{2,3}\)?[\s.-]?\d{3,4}[\s.-]?\d{4}(?![\d-])/g,
  id: /(^|[^a-z0-9ñ&])(?:[a-z]{4}\d{6}[hmx][a-z]{5}[a-z\d]\d|[a-zñ&]{3,4}[\s-]?\d{6}[\s-]?[a-z\d]{3}|\d{3}-\d{2}-\d{4})(?![a-z0-9])/g,
  account: /(^|[^\d])(?:\d[ -]?){9,18}\d(?!\d)/g,
};

/** Every place where it appears on a page. One find can take several boxes, when it goes on in the next line. */
export function find({ size, pieces }: PageText, pattern: RegExp, measure: Measure): Rect[][] {
  let text = "";
  const from: [piece: number, letter: number][] = [];
  pieces.forEach((piece, at) => {
    [...piece.text].reduce((letter, one) => {
      for (const plain of one === "ñ" || one === "Ñ" ? "ñ" : bare(one) || "") {
        text += plain;
        from.push([at, letter]);
      }
      return letter + one.length;
    }, 0);
    const next = pieces[at + 1];
    const away = next && Math.abs((next.x - piece.x) * -piece.dy + (next.y - piece.y) * piece.dx) > piece.size * 0.6;
    if (piece.last || away) {
      text += "\n";
      from.push([-1, 0]);
    }
  });
  // An "ñ" typed as "n", or the other way round, is the same letter when looking for words.
  const loose = pattern.source.includes("ñ") ? text : text.replace(/ñ/g, "n");
  const found: Rect[][] = [];
  for (const match of loose.matchAll(pattern)) {
    const start = match.index + (match[1]?.length ?? 0);
    const spans = new Map<number, [number, number]>();
    for (let at = start; at < match.index + match[0].length; at++) {
      const [piece, letter] = from[at];
      if (piece < 0) continue;
      const span = spans.get(piece);
      if (span) span[1] = letter + 1;
      else spans.set(piece, [letter, letter + 1]);
    }
    const boxes = [...spans].filter(([piece, [a, b]]) => pieces[piece].text.slice(a, b).trim()).map(([piece, [a, b]]) => boxOf(pieces[piece], a, b, size, measure));
    if (boxes.length) found.push(boxes);
  }
  return found;
}
/** Some files don't say which letter each drawing is: the page looks fine, but its text is nonsense. */
export function garbled({ pieces }: PageText): boolean {
  let [all, odd] = [0, 0];
  for (const { text } of pieces) for (const letter of text) {
    if (/\s/.test(letter)) continue;
    all++;
    if (/[\p{C}\ufffd]/u.test(letter)) odd++;
  }
  return all > 20 && odd > all * 0.3;
}
/** Part of a text made of words that look like words, from 0 to 1. A page read on its side has very few. */
export function sense(text: string): number {
  const words = text.split(/\s+/).filter(Boolean);
  const all = words.reduce((sum, word) => sum + word.length, 0);
  const good = words.filter((word) => /^[¿¡("«“]?(?:\p{L}\p{Ll}{2,}|\p{Lu}{4,}|\d[\d.,/-]{2,})[.,;:)"»”?!]*$/u.test(word)).reduce((sum, word) => sum + word.length, 0);
  return all ? good / all : 0;
}
/** A page with hardly a word is a scan or a photo. */
export const looksScanned = (page: PageText): boolean => garbled(page) || page.pieces.reduce((sum, { text }) => sum + text.replace(/\s/g, "").length, 0) < 12;
