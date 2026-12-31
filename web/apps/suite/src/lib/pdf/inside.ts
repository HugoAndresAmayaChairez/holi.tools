import type { Piece, PageText } from "./text";
import { load, withPage, type Viewable } from "./view";

/** What a page is made of, as PDF.js reads it: text with its letters, pictures and ruled lines. */
type Matrix = [number, number, number, number, number, number];
const by = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** The text of a page as the file shows it, without any turn made here. */
export const textOf = (file: Viewable, index: number): Promise<PageText> =>
  withPage(file, index, async (page) => {
    const { transform, width, height } = page.getViewport({ scale: 1 });
    const { items, styles } = await page.getTextContent();
    const pieces: Piece[] = [];
    for (const item of items) {
      if (!("str" in item)) continue;
      if (!item.str) {
        if (item.hasEOL && pieces.length) pieces[pieces.length - 1].last = true;
        continue;
      }
      const [a, b, c, d, x, y] = by(transform as Matrix, item.transform as number[]);
      const long = Math.hypot(a, b) || 1;
      pieces.push({
        text: item.str, x, y, dx: a / long, dy: b / long, width: item.width, size: Math.hypot(c, d) || item.height || 8,
        font: item.fontName, family: styles[item.fontName]?.fontFamily ?? "sans-serif", last: item.hasEOL,
      });
    }
    return { size: { width, height }, pieces };
  });

export interface Face {
  name: string;
  bold: boolean;
  italic: boolean;
}
/** In points from the top left corner. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Insides {
  faces: Map<string, Face>;
  pictures: Area[];
  /** Straight lines and thin bars that go across, as tables have. */
  rules: Area[];
}
export async function insideOf(file: Viewable, index: number): Promise<Insides> {
  const { lib } = await load();
  const { OPS } = lib;
  return withPage(file, index, async (page) => {
    const view = page.getViewport({ scale: 1 }).transform as Matrix;
    const { fnArray, argsArray } = await page.getOperatorList();
    const faces = new Map<string, Face>();
    const pictures: Area[] = [];
    const rules: Area[] = [];
    const fonts = new Set<string>();
    let now = view;
    const kept: Matrix[] = [];
    const area = (x0: number, y0: number, x1: number, y1: number): Area => {
      const [xs, ys] = [[x0, x1], [y0, y1]];
      const points = xs.flatMap((x) => ys.map((y) => [now[0] * x + now[2] * y + now[4], now[1] * x + now[3] * y + now[5]]));
      const [left, top] = [Math.min(...points.map(([x]) => x)), Math.min(...points.map(([, y]) => y))];
      return { x: left, y: top, width: Math.max(...points.map(([x]) => x)) - left, height: Math.max(...points.map(([, y]) => y)) - top };
    };
    const rule = (one: Area) => {
      if (one.height < 2.5 && one.width > 24 && rules.length < 5000) rules.push(one);
    };
    fnArray.forEach((code, at) => {
      const args = argsArray[at] as unknown[];
      switch (code) {
        case OPS.save: kept.push(now); break;
        case OPS.restore: case OPS.paintFormXObjectEnd: now = kept.pop() ?? view; break;
        case OPS.transform: now = by(now, args as number[]); break;
        case OPS.paintFormXObjectBegin:
          kept.push(now);
          if (args[0]) now = by(now, args[0] as number[]);
          break;
        case OPS.beginAnnotation:
          kept.push(now);
          now = by(by(view, args[2] as number[]), args[3] as number[]);
          break;
        case OPS.endAnnotation: now = kept.pop() ?? view; break;
        case OPS.setFont: {
          fonts.add(args[0] as string);
          break;
        }
        case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject:
          pictures.push(area(0, 0, 1, 1));
          break;
        case OPS.constructPath: {
          const [data] = args[1] as [ArrayLike<number> | null];
          if (!data || !("length" in data) || data.length > 60_000) break;
          let [x, y] = [0, 0];
          for (let step = 0; step < data.length; ) {
            const kind = data[step++];
            if (kind === 0) [x, y] = [data[step++], data[step++]];
            else if (kind === 1) {
              const [toX, toY] = [data[step++], data[step++]];
              rule(area(x, y, toX, toY));
              [x, y] = [toX, toY];
            } else if (kind === 2) {
              [x, y] = [data[step + 4], data[step + 5]];
              step += 6;
            } else if (kind === 3) {
              [x, y] = [data[step + 2], data[step + 3]];
              step += 4;
            }
          }
          break;
        }
      }
    });
    // The letters inside a file take a moment to be ready.
    await Promise.race([
      Promise.all([...fonts].map((id) => new Promise<void>((resolve) => {
        page.commonObjs.get(id, (font: { name?: string; bold?: boolean; black?: boolean; italic?: boolean } | null) => {
          const name = font?.name ?? "";
          faces.set(id, { name, bold: !!font?.bold || !!font?.black || /bold|black|heavy|demi|medi(?!um)|cmb/i.test(name), italic: !!font?.italic || /ital|obli|cmti/i.test(name) });
          resolve();
        });
      }))),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    return { faces, pictures, rules };
  });
}
