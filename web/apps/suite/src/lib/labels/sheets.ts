/** Sizes of labels and badges, and where each one falls on the paper. All in millimetres. */
import type { Text } from "../i18n";

export type PaperName = "letter" | "a4";
export const PAPERS: Record<PaperName, [width: number, height: number]> = { letter: [215.9, 279.4], a4: [210, 297] };
/** What a home printer cannot reach. */
const EDGE = 6;

export interface Stock {
  id: string;
  /** Printed as it is: the name of the size or of the product. */
  name: Text | (string & {});
  width: number;
  height: number;
  /** Only sheets that are sold already cut say how many fit and how far apart. */
  sheet?: { paper: PaperName; columns: number; rows: number; gapX: number; gapY: number };
  round?: number;
}
const inch = 25.4;
const cut = (id: string, name: string, paper: PaperName, columns: number, rows: number, width: number, height: number, stepX: number, stepY: number, round = 1.6): Stock => ({
  id, name, width, height, round, sheet: { paper, columns, rows, gapX: stepX - width, gapY: stepY - height },
});
const us = (id: string, name: string, columns: number, rows: number, width: number, height: number, stepX = width, stepY = height, round = 1.6) =>
  cut(id, name, "letter", columns, rows, width * inch, height * inch, stepX * inch, stepY * inch, round);

/** Checked against the Avery templates of gLabels and the size of the paper: all are centred on it. */
export const CUT: Stock[] = [
  us("5160", "Avery 5160", 3, 10, 2.625, 1, 2.75),
  us("5161", "Avery 5161", 2, 10, 4, 1, 4.1875),
  us("5162", "Avery 5162", 2, 7, 4, 4 / 3, 4.1875),
  us("5163", "Avery 5163", 2, 5, 4, 2, 4.1875, 2, 3),
  us("5164", "Avery 5164", 2, 3, 4, 10 / 3, 4.1875, 10 / 3, 3),
  us("5167", "Avery 5167", 4, 20, 1.75, 0.5, 2.0625),
  us("5168", "Avery 5168", 2, 2, 3.5, 5, 4),
  us("5371", "Avery 5371", 2, 5, 3.5, 2, 3.5, 2, 0),
  us("5392", "Avery 5392", 2, 3, 4, 3, 4, 3, 0),
  us("5395", "Avery 5395", 2, 4, 3.375, 7 / 3, 3.75, 2.5, 4.8),
  cut("L7160", "Avery L7160", "a4", 3, 7, 63.5, 38.1, 66.04, 38.1),
  cut("L7163", "Avery L7163", "a4", 2, 7, 99.1, 38.1, 101.6, 38.1),
  cut("L7165", "Avery L7165", "a4", 2, 4, 99.1, 67.7, 101.6, 67.7),
  cut("L7651", "Avery L7651", "a4", 5, 13, 38.1, 21.2, 40.6, 21.2),
  cut("L4785", "Avery L4785", "a4", 2, 5, 80, 50, 95, 55, 4),
];
/** Sizes to print on plain paper and cut out. */
export const FREE: Stock[] = [
  { id: "wide", name: "Horizontal", width: 4 * inch, height: 3 * inch },
  { id: "tall", name: "Vertical", width: 3 * inch, height: 4 * inch },
  { id: "event", name: "Grande", width: 100, height: 140 },
  { id: "card", name: "Credencial", width: 85.6, height: 54 },
  { id: "cardtall", name: "Credencial vertical", width: 54, height: 85.6 },
  { id: "small", name: "Chica", width: 50, height: 25 },
  { id: "medium", name: "Mediana", width: 70, height: 40 },
  { id: "large", name: "Grande", width: 100, height: 60 },
];
/** Rolls of the thermal printers used for parcels and products: one label is one page. */
export const ROLL: Stock[] = [
  { id: "roll50x25", name: "", width: 50, height: 25 },
  { id: "roll57x32", name: "", width: 57, height: 32 },
  { id: "roll100x50", name: "", width: 100, height: 50 },
  { id: "roll4x6", name: "", width: 4 * inch, height: 6 * inch },
];
export const stockOf = (id: string): Stock | undefined => [...CUT, ...FREE, ...ROLL].find((stock) => stock.id === id);

export interface Layout {
  /** Size of the page, already turned when that fits more. */
  page: [width: number, height: number];
  columns: number;
  rows: number;
  perPage: number;
  /** Top left corner of one place, counted by rows. */
  at(place: number): [x: number, y: number];
  cell: [width: number, height: number];
}
function fill(page: [number, number], cell: [number, number], columns: number, rows: number, gapX: number, gapY: number): Layout {
  const left = (page[0] - columns * cell[0] - (columns - 1) * gapX) / 2;
  const top = (page[1] - rows * cell[1] - (rows - 1) * gapY) / 2;
  return {
    page, columns, rows, perPage: columns * rows, cell,
    at: (place) => [left + (place % columns) * (cell[0] + gapX), top + Math.floor(place / columns) * (cell[1] + gapY)],
  };
}
/** The size of a label that has to be cut from `paper`, as many as fit. Null when not even one does. */
export function layoutOf(stock: Stock, paper: PaperName, roll: boolean, gap = 0): Layout | null {
  const cell: [number, number] = [stock.width, stock.height];
  if (roll) return fill(cell, cell, 1, 1, 0, 0);
  if (stock.sheet) {
    const { columns, rows, gapX, gapY, paper: own } = stock.sheet;
    return fill(PAPERS[own], cell, columns, rows, gapX, gapY);
  }
  const [wide, tall] = PAPERS[paper];
  const best = ([[wide, tall], [tall, wide]] as [number, number][])
    .map((page) => {
      const [columns, rows] = [0, 1].map((side) => Math.floor((page[side] - EDGE * 2 + gap + 0.01) / (cell[side] + gap)));
      return fill(page, cell, columns, rows, gap, gap);
    })
    .sort((a, b) => b.perPage - a.perPage)[0];
  return best.columns > 0 && best.rows > 0 ? best : null;
}

/** Which row goes in each place, with copies and the places already used of the first sheet left empty. */
export function places(copies: number[], skip: number): (number | null)[] {
  return [...Array.from({ length: skip }, () => null), ...copies.flatMap((times, row) => Array.from({ length: times }, () => row))];
}
