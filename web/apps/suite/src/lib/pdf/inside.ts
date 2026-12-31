import type { Letter, Piece, PageText } from "./text";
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

/** Every letter with its exact place, and what is written in its form, which is not part of the text of a page. */
export async function lettersOf(file: Viewable, index: number): Promise<{ letters: Letter[]; fields: Piece[] }> {
  const { OPS } = (await load()).lib;
  return withPage(file, index, async (page) => {
    const view = page.getViewport({ scale: 1 }).transform as Matrix;
    const { fnArray, argsArray } = await page.getOperatorList();
    type Font = { fontMatrix?: number[]; vertical?: boolean } | null;
    const fonts = new Map<string, Font>();
    const named = (name: string) => fonts.has(name) || fonts.set(name, null);
    fnArray.forEach((code, at) => {
      if (code === OPS.setFont) named(argsArray[at][0]);
      else if (code === OPS.setGState) for (const [key, value] of argsArray[at][0]) if (key === "Font") named(value[0]);
    });
    await Promise.race([
      Promise.all([...fonts.keys()].map((id) => new Promise<void>((resolve) => page.commonObjs.get(id, (font: Font) => resolve(void fonts.set(id, font)))))),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
    const start = { now: view, text: [1, 0, 0, 1, 0, 0] as Matrix, x: 0, y: 0, lineX: 0, lineY: 0, size: 0, font: null as Font, letter: 0, word: 0, across: 1, rise: 0, leading: 0 };
    let state = { ...start };
    const kept: (typeof start)[] = [];
    const letters: Letter[] = [];
    const fields: Piece[] = [];
    let inForm = false;
    const move = (x: number, y: number) => {
      state.x = state.lineX += x;
      state.y = state.lineY += y;
    };
    const back = () => (state = kept.pop() ?? { ...start });
    fnArray.forEach((code, at) => {
      const args = argsArray[at];
      switch (code) {
        case OPS.save: kept.push({ ...state }); break;
        case OPS.restore: case OPS.paintFormXObjectEnd: back(); break;
        case OPS.transform: state.now = by(state.now, args); break;
        case OPS.paintFormXObjectBegin:
          kept.push({ ...state });
          if (args[0]) state.now = by(state.now, args[0]);
          break;
        case OPS.beginAnnotation:
          kept.push({ ...state });
          state = { ...start, now: by(by(view, args[2]), args[3]) };
          inForm = true;
          break;
        case OPS.endAnnotation:
          back();
          inForm = false;
          break;
        case OPS.beginText: Object.assign(state, { text: start.text, x: 0, y: 0, lineX: 0, lineY: 0 }); break;
        case OPS.setFont: Object.assign(state, { font: fonts.get(args[0]) ?? null, size: args[1] }); break;
        case OPS.setGState:
          for (const [key, value] of args[0]) if (key === "Font") Object.assign(state, { font: fonts.get(value[0]) ?? null, size: value[1] });
          break;
        case OPS.setCharSpacing: state.letter = args[0]; break;
        case OPS.setWordSpacing: state.word = args[0]; break;
        case OPS.setHScale: state.across = args[0] / 100; break;
        case OPS.setTextRise: state.rise = args[0]; break;
        case OPS.setLeading: state.leading = -args[0]; break;
        case OPS.setLeadingMoveText:
          state.leading = args[1];
          move(args[0], args[1]);
          break;
        case OPS.moveText: move(args[0], args[1]); break;
        case OPS.nextLine: move(0, state.leading); break;
        case OPS.setTextMatrix: Object.assign(state, { text: args[0], x: 0, y: 0, lineX: 0, lineY: 0 }); break;
        case OPS.showText: {
          const { size, font } = state;
          const whole = by(state.now, state.text);
          const [long, tall] = [Math.hypot(whole[0], whole[1]) || 1, Math.hypot(whole[2], whole[3])];
          const each = size * (font?.fontMatrix?.[0] ?? 0.001);
          const own: Letter[] = [];
          for (const glyph of args[0] as (number | { unicode: string; width: number; isSpace: boolean })[]) {
            if (typeof glyph === "number") {
              state.x -= (glyph * size * state.across) / 1000;
              continue;
            }
            const width = glyph.width * each * state.across;
            const [, , , , x, y] = by(whole, [1, 0, 0, 1, state.x, state.y + state.rise]);
            // Written from top to bottom, the place of each letter is another matter: the measured one is used.
            if (!font?.vertical) own.push({ text: glyph.unicode, x, y, width: Math.abs(width) * long });
            state.x += width + (state.letter + (glyph.isSpace ? state.word : 0)) * state.across;
          }
          letters.push(...own);
          const [first, end] = [own[0], own[own.length - 1]];
          const text = own.map((one) => one.text).join("");
          if (inForm && text.trim()) fields.push({ text, x: first.x, y: first.y, dx: whole[0] / long, dy: whole[1] / long, width: Math.hypot(end.x - first.x, end.y - first.y) + end.width, size: Math.abs(size) * tall, font: "", family: "sans-serif", last: true });
          break;
        }
      }
    });
    return { letters, fields };
  });
}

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
