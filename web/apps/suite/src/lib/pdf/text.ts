import { LANG, type Lang } from "../i18n";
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
  /** Read in a picture, where only the place of the whole word is known, from top to bottom: it is covered complete. */
  whole?: { top: number; bottom: number };
}
export interface PageText {
  size: PageSize;
  pieces: Piece[];
  letters?: Letter[];
}
/** Width of some text in a family of letters, in any unit. */
export type Measure = (text: string, family: string) => number;

/** A letter as the file draws it: where its foot starts and how far it goes in the direction of reading. */
export interface Letter {
  text: string;
  x: number;
  y: number;
  width: number;
}
/** Where each letter of a piece starts and ends, from its beginning. Null when the drawing does not match the text. */
export function lettersIn(piece: Piece, letters: Letter[]): [from: number, to: number][] | null {
  const near = letters.flatMap((letter) => {
    const [x, y] = [letter.x - piece.x, letter.y - piece.y];
    const along = x * piece.dx + y * piece.dy;
    const level = Math.abs(y * piece.dx - x * piece.dy) < piece.size * 0.1;
    return level && letter.text.trim() && along > piece.size * -0.2 && along + letter.width * 0.7 < piece.width + piece.size * 0.05 ? [{ ...letter, along }] : [];
  }).sort((a, b) => a.along - b.along);
  const flat = (text: string) => text.normalize("NFKC").replace(/\s/g, "");
  const ends: [number, number][] = [];
  let [at, left, last] = [-1, "", 0];
  for (const one of piece.text) {
    let place: [number, number] = [last, last];
    for (const sign of flat(one)) {
      if (!left) left = flat(near[++at]?.text ?? "");
      if (!left.startsWith(sign)) return null;
      left = left.slice(sign.length);
      place = [near[at].along, near[at].along + near[at].width];
      last = place[1];
    }
    // As many as the parts that JavaScript counts in it.
    for (let part = 0; part < one.length; part++) ends.push(place);
  }
  return !left && at === near.length - 1 ? ends : null;
}

/** The place of some letters of a piece, in fractions of the page and with a little air. */
export function boxOf(piece: Piece, from: number, to: number, page: PageSize, measure: Measure, letters?: Letter[]): Rect {
  // The picture says later how far its ink goes.
  if (piece.whole) return { x: piece.x / page.width, y: piece.whole.top / page.height, width: piece.width / page.width, height: (piece.whole.bottom - piece.whole.top) / page.height };
  let [start, end] = [0, piece.width];
  const air = piece.size * 0.15;
  const exact = letters && lettersIn(piece, letters);
  if (exact) {
    const places = exact.slice(from, to);
    [start, end] = [Math.min(...places.map(([a]) => a)), Math.max(...places.map(([, b]) => b))];
  } else {
    // Measured with other letters, the error grows along the line: better too much than too little.
    const whole = measure(piece.text, piece.family) || 1;
    const part = (at: number) => (measure(piece.text.slice(0, at), piece.family) / whole) * piece.width;
    const slack = Math.max(piece.size * 0.6, piece.width * 0.03);
    [start, end] = [Math.max(0, part(from) - slack), Math.min(piece.width, part(to) + slack)];
  }
  [start, end] = [start - air, end + air];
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
const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = String.raw`(?:\+?\d{1,3}[\s.-]?)?\(?\d{2,3}\)?[\s.-]?\d{3,4}[\s.-]?\d{4}`;
const ACCOUNT = String.raw`(?:\d[ -]?){9,18}\d`;
/** European account number: letters and digits in groups of four, with a dozen digits at least. */
const IBAN = String.raw`[a-z]{2}\d{2}(?=(?:[a-z\s]*\d){10})(?:\s?[a-z\d]{4}){3,7}(?:\s?[a-z\d]{1,3})?`;
/** How each country writes its phones and the numbers that identify a person. The rest use the ones of Mexico and the United States. */
const OWN: Partial<Record<Lang, { phone: string; id: string; account?: string }>> = {
  // CPF, CNPJ and RG.
  pt: { phone: String.raw`(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[\s.-]?\d{4}`, id: String.raw`\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}|\d{1,2}\.\d{3}\.\d{3}-[\dx]` },
  // Social security number.
  fr: { phone: String.raw`(?:(?:\+|00)33\s?(?:\(0\)\s?)?|0)[1-9](?:[\s.-]?\d{2}){4}`, id: String.raw`[12]\s?\d{2}\s?\d{2}\s?(?:\d{2}|2[ab])\s?\d{3}\s?\d{3}(?:\s?\d{2})?`, account: IBAN },
  // Tax and social insurance numbers.
  de: { phone: String.raw`(?:(?:\+|00)49[\s/-]?(?:\(0\)\s?)?|\(?0)[1-9]\d{1,4}\)?[\s/-]{0,3}\d{2,}(?:[\s-]?\d{2,}){0,3}`, id: String.raw`\d{2}\s?\d{3}\s?\d{3}\s?\d{3}|\d{2}\s?\d{6}\s?[a-z]\s?\d{3}`, account: IBAN },
  // Codice fiscale.
  it: { phone: String.raw`(?:(?:\+|00)39\s?)?(?:3\d{2}[\s.-]?\d{3}[\s.-]?\d{3,4}|0\d{1,3}[\s./-]?\d{5,8})`, id: String.raw`[a-z]{6}\s?\d{2}[a-z]\d{2}\s?[a-z]\d{3}[a-z]`, account: IBAN },
};
/** Written over text without accents or capitals. The first group, if any, is not part of what was found. */
export function kindsOf(lang: Lang): Record<Kind, RegExp> {
  const own = OWN[lang];
  return {
    mail: MAIL,
    phone: new RegExp(String.raw`(^|[^\d-])(?:${own ? `${own.phone}|` : ""}${PHONE})(?![\d-])`, "g"),
    id: own
      ? new RegExp(String.raw`(^|[^a-z0-9])(?:${own.id})(?![a-z0-9])`, "g")
      : /(^|[^a-z0-9ñ&])(?:[a-z]{4}\d{6}[hmx][a-z]{5}[a-z\d]\d|[a-zñ&]{3,4}[\s-]?\d{6}[\s-]?[a-z\d]{3}|\d{3}-\d{2}-\d{4})(?![a-z0-9])/g,
    account: new RegExp(own?.account ? String.raw`(^|[^a-z\d])(?:${own.account}|${ACCOUNT})(?![a-z\d])` : String.raw`(^|[^\d])${ACCOUNT}(?!\d)`, "g"),
  };
}
export const KINDS = kindsOf(LANG);
/** Digits, and the letters that a scan reader takes for them. */
const D = "[\\doilsbzgq]";
/** At least so many true digits ahead, so that words are not taken for numbers. */
const real = (least: number) => `(?=(?:[oilsbzgq\\s.()+/-]*\\d){${least}})`;
/** The same in a scan, where the reader takes some signs for others: above all the "@", which it often reads as a letter or a space. */
export function looseOf(lang: Lang): Record<Kind, RegExp> {
  const own = OWN[lang];
  const loose = (strict: string) =>
    strict.replaceAll("[\\dx]", "[\\doilsbzgqx]").replaceAll("[1-9]", D).replaceAll("0)", "[0o])").replaceAll("|0", "|[0o]").replace(/(?<!\[)\\d/g, () => D);
  // The Italian number is mostly letters, so there it is enough to have some digits among them.
  const id = own && (lang === "it" ? `(?=(?:[a-z]*\\d){4})[a-z\\d]{15,17}` : `${real(7)}(?:${loose(own.id)})`);
  return {
    mail: /(?:[\w.+-]+[^\w\s@]{0,2} ?)?[^\s@]*@+ ?[\w-]+(?:[., ][\w-]+)+|(?:[\w.+-]+ ?)?(?<![\w./])(?!www\.|https?:)[^\s@/]*[\w-]\.(?:com|net|org|edu|gob|gov|info|mx|es|io|co|us|ar|cl|pe|br|pt|fr|de|it|ch|at|be|lu|eu)(?![\w])/g,
    phone: new RegExp(`(^|[^\\w-])(?:${own ? `${real(7)}(?:${loose(own.phone)})|` : ""}${real(8)}(?:\\+?${D}{1,3}[\\s.-]?)?\\(?${D}{2,3}\\)?[\\s.-]?${D}{3,4}[\\s.-]?${D}{4})(?![\\w-])`, "g"),
    id: new RegExp(id
      ? `(^|[^a-z0-9])(?:${id}|${own.id})(?![a-z0-9])`
      : `(^|[^a-z0-9ñ&])(?:(?=(?:[a-z]*\\d){4})[a-z\\d]{17,19}|[a-zñ&\\d]{3,5}[\\s-]?${real(4)}${D}{6}[\\s-]?[a-z\\d]{2,4}|${real(7)}${D}{3}-${D}{2}-${D}{4})(?![a-z0-9])`, "g"),
    account: new RegExp(`(^|[^\\w])(?:${own?.account ? `${own.account}|` : ""}${real(8)}(?:${D}[ -]?){9,18}${D})(?!\\w)`, "g"),
  };
}
export const LOOSE = looseOf(LANG);

/** Every place where it appears on a page. One find can take several boxes, when it goes on in the next line. */
export function find({ size, pieces, letters }: PageText, pattern: RegExp, measure: Measure): Rect[][] {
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
    const boxes = [...spans].filter(([piece, [a, b]]) => pieces[piece].text.slice(a, b).trim()).map(([piece, [a, b]]) => boxOf(pieces[piece], a, b, size, measure, letters));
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
