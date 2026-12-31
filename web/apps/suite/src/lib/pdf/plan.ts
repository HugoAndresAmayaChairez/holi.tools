import { LANG } from "../i18n";
import type { Numbers, Water } from "./ink";

/** Decisions about pages, without pixels or a screen. */

/** A rectangle in fractions of the page as it is seen. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** Something placed on a page: a signature, a text, a tick. */
export interface Mark extends Rect {
  id: string;
  art: string;
  /** Turn the page had when this was placed, so it keeps lying on the paper. */
  turn: number;
}
export interface Item {
  id: string;
  source: number;
  page: number;
  turn: number;
  marks: Mark[];
  /** A new file starts at this page. */
  cut?: boolean;
}

export type Split = "one" | "cuts" | "each" | "every";
export type Level = "none" | "high" | "medium" | "low" | "target";
export interface Settings {
  split: Split;
  every: number;
  level: Level;
  /** Largest file wanted, in KB. */
  target: number;
  numbers: Numbers | null;
  water: Water | null;
  /** Scans carry the words that were read in them. */
  words: boolean;
  /** For pages saved as pictures. */
  picture: { type: "jpeg" | "png"; dpi: number };
}
export const DEFAULTS: Settings = { split: "one", every: 2, level: "none", target: 2000, numbers: null, water: null, words: true, picture: { type: "jpeg", dpi: 150 } };

export interface Strength {
  dpi: number;
  quality: number;
}
export const LEVELS: Record<Exclude<Level, "none" | "target">, Strength> = {
  high: { dpi: 220, quality: 82 },
  medium: { dpi: 150, quality: 72 },
  low: { dpi: 100, quality: 52 },
};
/** From best to lightest, to find the best one that fits a limit. */
const RUNGS: Strength[] = [
  { dpi: 300, quality: 88 }, { dpi: 220, quality: 82 }, { dpi: 180, quality: 76 }, { dpi: 150, quality: 70 }, { dpi: 130, quality: 62 },
  { dpi: 110, quality: 55 }, { dpi: 96, quality: 46 }, { dpi: 80, quality: 38 }, { dpi: 64, quality: 30 }, { dpi: 50, quality: 24 },
];
/** With a step between every two, so a size limit is used well. */
export const LADDER: Strength[] = RUNGS.flatMap((rung, at) => {
  const next = RUNGS[at + 1];
  return next ? [rung, { dpi: Math.round((rung.dpi + next.dpi) / 2), quality: Math.round((rung.quality + next.quality) / 2) }] : [rung];
});

/** "Oficio" in Mexico is 34 cm tall; US Legal is 14 inches. */
const POINTS = { letter: [612, 792], legal: [612, LANG === "es" ? 964 : 1008], a4: [595.28, 841.89] } as const;
export type PaperName = "photo" | keyof typeof POINTS;
export interface Paper {
  size: PaperName;
  margin: number;
}
export const paperSize = (paper: Paper): readonly [number, number] => (paper.size === "photo" ? [0, 0] : POINTS[paper.size]);

/** "1-3, 8, 12-" as page positions from 0; null when it cannot be read. */
export function parsePages(text: string, total: number): number[] | null {
  const found = new Set<number>();
  for (const part of text.replace(/\s*[-–]\s*/g, "-").split(/[,;\s]+/).filter(Boolean)) {
    const range = /^(\d+)?(-)?(\d+)?$/.exec(part);
    if (!range || (!range[1] && !range[3])) return null;
    const from = Number(range[1] ?? 1);
    const to = range[2] ? Number(range[3] ?? total) : from;
    if (from < 1 || to < from || from > total) return null;
    for (let page = from; page <= Math.min(to, total); page++) found.add(page - 1);
  }
  return [...found].sort((a, b) => a - b);
}

/** Take some pages out and drop them, in their order, before position `to` of the current list. */
export function moveItems(items: Item[], ids: Set<string>, to: number): Item[] {
  const moving = items.filter((item) => ids.has(item.id));
  const before = items.slice(0, to).filter((item) => !ids.has(item.id));
  const after = items.slice(to).filter((item) => !ids.has(item.id));
  return [...before, ...moving, ...after];
}

export function groupsOf(items: Item[], { split, every }: Pick<Settings, "split" | "every">): Item[][] {
  if (split === "each") return items.map((item) => [item]);
  const groups: Item[][] = [];
  items.forEach((item, at) => {
    const starts = at === 0 || (split === "cuts" && item.cut) || (split === "every" && at % Math.max(1, every) === 0);
    if (starts) groups.push([item]);
    else groups[groups.length - 1].push(item);
  });
  return groups;
}

export const addTurn = (turn: number, by: number): number => (((turn + by) % 360) + 360) % 360;

/** Where a rectangle lands once the page under it is turned clockwise. */
export function turnRect({ x, y, width, height }: Rect, by: number): Rect {
  switch (addTurn(by, 0)) {
    case 90: return { x: 1 - y - height, y: x, width: height, height: width };
    case 180: return { x: 1 - x - width, y: 1 - y - height, width, height };
    case 270: return { x: y, y: 1 - x - width, width: height, height: width };
    default: return { x, y, width, height };
  }
}
/** A mark as it is seen on its page now, and back. */
export const seen = (mark: Mark, item: Pick<Item, "turn">): Rect => turnRect(mark, item.turn - mark.turn);
export function placed(mark: Mark, rect: Rect, item: Pick<Item, "turn">): Mark {
  return { ...mark, ...turnRect(rect, mark.turn - item.turn) };
}
export const inside = (rect: Rect): Rect => ({
  ...rect,
  x: Math.max(0, Math.min(1 - rect.width, rect.x)),
  y: Math.max(0, Math.min(1 - rect.height, rect.y)),
});

/** A name every system accepts, keeping accents and spaces. */
export const cleanName = (text: string, other: string): string =>
  text.replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 120) || other;

export function outputNames(base: string, groups: number, end = "pdf"): string[] {
  const digits = String(groups).length;
  return groups === 1 ? [`${base}.${end}`] : Array.from({ length: groups }, (_, at) => `${base}-${String(at + 1).padStart(digits, "0")}.${end}`);
}

/** Pages of one group in the numbers the engine reads. */
export function encode(group: Item[], pictures: Map<string, number>): Float32Array {
  return Float32Array.from(
    group.flatMap((item) => {
      const marks = item.marks.filter((mark) => pictures.has(mark.art));
      return [item.source, item.page, item.turn, marks.length, ...marks.flatMap((mark) => [pictures.get(mark.art)!, mark.turn, mark.x, mark.y, mark.width, mark.height])];
    }),
  );
}
