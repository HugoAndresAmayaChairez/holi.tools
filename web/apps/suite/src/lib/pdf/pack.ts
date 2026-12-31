import { plainLetters, type Line } from "./ink";
import type { PageSize } from "./view";

/** The papers of an application: each one with its photos and PDFs, in the order they are handed in. */
export interface Piece {
  /** The file, among the open ones. */
  id: string;
  /** Degrees added by hand. */
  turn: number;
}
export interface Papers {
  id: string;
  name: string;
  files: Piece[];
  /** Two photos share a sheet, like the front and back of a card. */
  pair: boolean;
}
export type Out = "one" | "each";

/** What goes on the same page or pages: a PDF, a photo, or two photos together. */
export function sheetsOf({ files, pair }: Pick<Papers, "files" | "pair">, isPhoto: (id: string) => boolean): Piece[][] {
  const sheets: Piece[][] = [];
  for (const file of files) {
    const last = sheets[sheets.length - 1];
    if (pair && last?.length === 1 && isPhoto(last[0].id) && isPhoto(file.id)) last.push(file);
    else sheets.push([file]);
  }
  return sheets;
}
/** Two photos one above the other, as large as they fit and never wider than a card would look well. */
export function pairOn(page: PageSize, photos: PageSize[]): (PageSize & { x: number; y: number })[] {
  const [side, gap] = [page.width * 0.12, page.height * 0.05];
  const room = { width: page.width - side * 2, height: (page.height - gap * 3) / 2 };
  return photos.map(({ width, height }, at) => {
    const scale = Math.min(room.width / width, room.height / height);
    const size = { width: width * scale, height: height * scale };
    return { ...size, x: (page.width - size.width) / 2, y: gap + at * (room.height + gap) + (room.height - size.height) / 2 };
  });
}

/** Letters that every PDF reader carries; the rest would come out as boxes. */
export const plainText = (text: string): string => [...text.normalize("NFC")].filter(plainLetters).join("").replace(/\s+/g, " ").trim();

export interface Entry {
  name: string;
  /** First page, counting from 1. */
  page: number;
}
/** How many entries a cover sheet holds. */
export const perCover = (page: PageSize): number => Math.floor((page.height - 230) / 24);
/** The list of what is inside, with the page where each one starts. `before` counts those on earlier covers and `measure` is for letters of one point. */
export function coverLines(title: string, entries: Entry[], before: number, page: PageSize, measure: (text: string) => number): Line[] {
  const base = { turn: 0, width: 0, angle: 0, anchor: 0, color: [0.09, 0.08, 0.12], alpha: 1, bold: false, hidden: false } as const;
  const at = (x: number, y: number) => ({ x: x / page.width, y: y / page.height });
  const [left, right] = [64, page.width - 64];
  const fit = (text: string, size: number, room: number): string => {
    if (measure(text) * size <= room) return text;
    let end = text.length;
    while (end > 1 && measure(`${text.slice(0, end)}…`) * size > room) end--;
    return `${text.slice(0, end).trimEnd()}…`;
  };
  const lines: Line[] = [{ ...base, text: fit(plainText(title), 24, right - left), size: 24, bold: true, ...at(left, 112) }];
  entries.forEach(({ name, page: first }, row) => {
    const y = 164 + row * 24;
    lines.push({ ...base, text: `${before + row + 1}.`, size: 12, anchor: 1, ...at(left + 18, y) }, { ...base, text: fit(plainText(name), 12, right - left - 70), size: 12, ...at(left + 26, y) }, { ...base, text: String(first), size: 12, anchor: 1, ...at(right, y) });
  });
  return lines;
}
