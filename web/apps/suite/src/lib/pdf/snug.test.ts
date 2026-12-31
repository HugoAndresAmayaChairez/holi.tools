import { describe, expect, it } from "vitest";
import { snug, type Grey } from "./snug";

const [width, height] = [300, 80];
/** Dark bars on light paper: left, top, right, bottom. */
const paint = (bars: number[][], [paper, ink] = [240, 30]): Grey => {
  const data = new Uint8Array(width * height).fill(paper);
  for (const [left, top, right, bottom] of bars) for (let y = top; y < bottom; y++) data.fill(ink, y * width + left, y * width + right);
  return { width, height, data };
};
const box = (picture: Grey, left: number, top: number, right: number, bottom: number) => {
  const { x, y, width: w, height: h } = snug(picture, { x: left / width, y: top / height, width: (right - left) / width, height: (bottom - top) / height });
  return [x * width, y * height, (x + w) * width, (y + h) * height];
};
/** A word of five letters, the second one tall, and the next word. */
const WORD = [[100, 40, 107, 50], [109, 32, 111, 50], [113, 40, 120, 50], [122, 40, 129, 50], [131, 40, 138, 50]];
const NEXT = [[144, 40, 151, 50], [153, 40, 160, 50]];

describe("covering all the ink of a word in a scan", () => {
  it("reaches the tips and the letters that the reader left out, and not the next word", () => {
    for (const picture of [paint([...WORD, ...NEXT]), paint([...WORD, ...NEXT], [40, 230])]) {
      const [left, top, right, bottom] = box(picture, 109, 36, 128, 50);
      expect(left).toBeLessThan(100);
      expect(top).toBeLessThan(32);
      expect(right).toBeGreaterThan(138);
      expect(right).toBeLessThan(144);
      expect(bottom).toBeGreaterThan(50);
    }
  });
  it("does not follow the line of a table nor the line of text above", () => {
    const [left, top, right] = box(paint([...WORD, [10, 52, 290, 54], [60, 14, 200, 24]]), 100, 34, 138, 50);
    expect([left > 85, top > 26, right < 155]).toEqual([true, true, true]);
  });
  it("leaves an empty place as it was, or nearly", () => {
    const [left, , right] = box(paint([]), 100, 34, 138, 50);
    expect([left, right]).toEqual([expect.closeTo(98), expect.closeTo(140)]);
  });
});
