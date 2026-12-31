import type { Rect } from "./plan";

/** A page as shades of grey, one byte per dot. */
export interface Grey {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}
/** Edges in dots; the last ones are not part of it. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const join = (a: Box, b: Box): Box => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) });
const shared = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * The place of a word read in a picture, stretched until it holds all of its ink.
 * The reader gives a box that may cut the tips of tall letters or leave out the first
 * and the last one, so every stroke that starts inside is followed to its end, and so
 * are the strokes next to it, as long as there is no space between words.
 */
export function snug({ width, height, data }: Grey, rect: Rect): Rect {
  const word: Box = { left: rect.x * width, top: rect.y * height, right: (rect.x + rect.width) * width, bottom: (rect.y + rect.height) * height };
  const tall = Math.max(4, word.bottom - word.top);
  // Only the surroundings: an email can be long, and the reader may have seen only its end.
  const [x0, y0] = [Math.max(0, Math.floor(word.left - tall * 12)), Math.max(0, Math.floor(word.top - tall * 1.5))];
  const [x1, y1] = [Math.min(width, Math.ceil(word.right + tall * 12)), Math.min(height, Math.ceil(word.bottom + tall * 1.5))];
  const [across, down] = [x1 - x0, y1 - y0];
  if (across < 2 || down < 2) return rect;

  // Paper and ink, by what there is right here: a photo has shadows.
  const shades = new Uint32Array(256);
  let all = 0;
  // With some room around, or thick letters would pass for the paper.
  const room = tall * 0.4;
  for (let y = Math.max(y0, Math.floor(word.top - room)); y < Math.min(y1, word.bottom + room); y++) for (let x = Math.max(x0, Math.floor(word.left - room)); x < Math.min(x1, word.right + room); x++, all++) shades[data[y * width + x]]++;
  const shade = (part: number) => {
    let [seen, at] = [0, 0];
    while (at < 255 && (seen += shades[at]) < all * part) at++;
    return at;
  };
  const [dark, light] = [shade(0.03), shade(0.97)];
  // White letters on a dark band are ink too.
  const middle = shade(0.5);
  const inverse = middle - dark < light - middle;
  const [paper, ink] = inverse ? [shade(0.35), light] : [shade(0.65), dark];
  const least = Math.max(14, Math.abs(paper - ink) * 0.3);
  const inked = (x: number, y: number) => (inverse ? data[y * width + x] - paper : paper - data[y * width + x]) > least;

  // Every stroke: the dots that touch each other.
  const label = new Int32Array(across * down);
  const strokes: (Box & { dots: number; inside: number })[] = [];
  const line: number[] = [];
  for (let start = 0; start < label.length; start++) {
    if (label[start] || !inked(x0 + (start % across), y0 + Math.floor(start / across))) continue;
    const one = { left: Infinity, top: Infinity, right: 0, bottom: 0, dots: 0, inside: 0 };
    strokes.push(one);
    label[start] = strokes.length;
    line.push(start);
    while (line.length) {
      const at = line.pop()!;
      const [col, row] = [at % across, Math.floor(at / across)];
      const [x, y] = [x0 + col, y0 + row];
      one.dots++;
      if (x + 1 > word.left && x < word.right && y + 1 > word.top && y < word.bottom) one.inside++;
      one.left = Math.min(one.left, x);
      one.right = Math.max(one.right, x + 1);
      one.top = Math.min(one.top, y);
      one.bottom = Math.max(one.bottom, y + 1);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const [nextCol, nextRow] = [col + dx, row + dy];
        if (nextCol < 0 || nextRow < 0 || nextCol >= across || nextRow >= down) continue;
        const next = nextRow * across + nextCol;
        if (label[next] || !inked(x0 + nextCol, y0 + nextRow)) continue;
        label[next] = strokes.length;
        line.push(next);
      }
    }
  }

  // Lines of a table, underlines and stains join many words: of those, only what is close.
  const wide = word.right - word.left;
  const huge = (one: Box) => one.bottom - one.top > tall * 1.7 || one.right - one.left > wide + tall * 3;
  let box = { ...word };
  const taken = new Set<number>();
  strokes.forEach((one, at) => {
    if (!one.inside) return;
    if (huge(one)) {
      taken.add(at);
      const reach = tall * 0.35;
      for (let y = Math.max(y0, Math.floor(word.top - reach)); y < Math.min(y1, word.bottom + reach); y++) for (let x = Math.max(x0, Math.floor(word.left - reach)); x < Math.min(x1, word.right + reach); x++) {
        if (label[(y - y0) * across + x - x0] === at + 1) box = join(box, { left: x, top: y, right: x + 1, bottom: y + 1 });
      }
    } else if (one.inside > one.dots * 0.3) {
      taken.add(at);
      box = join(box, one);
    }
  });
  // Letters next to it, one after another, on the same line.
  const space = Math.max(1.5, tall * 0.15);
  for (let grown = true; grown; ) {
    grown = false;
    strokes.forEach((one, at) => {
      if (taken.has(at) || huge(one) || one.dots < 3) return;
      const level = shared(one.top, one.bottom, word.top, word.bottom) >= (one.bottom - one.top) * 0.5;
      const beside = level && one.left < box.right + space && one.right > box.left - space;
      // Dots and accents over its letters.
      const over = one.bottom - one.top < tall * 0.35 && shared(one.left, one.right, box.left, box.right) > 0 && one.bottom > word.top - tall * 0.2 && one.top < word.bottom + tall * 0.1;
      if (!beside && !over) return;
      taken.add(at);
      box = join(box, one);
      grown = true;
    });
  }
  // Faint dots around each letter.
  const air = Math.max(2, tall * 0.08);
  const [left, top] = [Math.max(0, box.left - air), Math.max(0, box.top - air)];
  return { x: left / width, y: top / height, width: (Math.min(width, box.right + air) - left) / width, height: (Math.min(height, box.bottom + air) - top) / height };
}
