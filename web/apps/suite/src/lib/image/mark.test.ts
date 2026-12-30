import { describe, expect, it } from "vitest";
import { markSize, NO_MARK, spots } from "./mark";
import { cutOut, painted, tidy } from "./matte";

describe("watermark", () => {
  it("stays inside the photo in the nine places", () => {
    for (const photo of [{ width: 4000, height: 3000 }, { width: 300, height: 1200 }]) {
      for (const art of [{ width: 3000, height: 210 }, { width: 500, height: 500 }]) {
        for (let place = 0; place < 9; place++) for (const kind of ["text", "logo"] as const) for (const size of [4, 100]) {
          const mark = { ...NO_MARK, kind, size, place };
          const [spot] = spots(photo, markSize(photo, art, mark), mark);
          expect(spot.width / spot.height).toBeCloseTo(art.width / art.height);
          expect(Math.min(spot.x, spot.y)).toBeGreaterThanOrEqual(-1);
          expect(spot.x + spot.width).toBeLessThanOrEqual(photo.width + 1);
          expect(spot.y + spot.height).toBeLessThanOrEqual(photo.height + 1);
        }
      }
    }
  });
  it("covers the corners when repeated, without thousands of copies", () => {
    const photo = { width: 1000, height: 600 };
    const mark = { ...NO_MARK, kind: "text" as const, tile: true, size: 4 };
    const all = spots(photo, markSize(photo, { width: 900, height: 210 }, mark), mark);
    expect(Math.max(...all.map((spot) => spot.x))).toBeGreaterThan(550);
    expect(all.length).toBeLessThan(5000);
  });
});

describe("cut-out", () => {
  const side = 60;
  const flat = (paint: (x: number) => number[]) => {
    const data = new Uint8ClampedArray(side * side * 4);
    for (let at = 0; at < side * side; at++) data.set([...paint(at % side), 255], at * 4);
    return { width: side, height: side, data };
  };
  it("clears the background, keeps the subject and leaves no old colour on the border", () => {
    // Red subject on green, mixed half and half in one column.
    const make = () => flat((x) => (x < 30 ? [200, 0, 0] : x === 30 ? [100, 100, 0] : [0, 200, 0]));
    const photo = make();
    cutOut(photo, make(), { width: side, height: side, alpha: Uint8Array.from({ length: side * side }, (_, at) => (at % side < 30 ? 255 : at % side === 30 ? 128 : 0)) });
    const at = (x: number) => [...photo.data.subarray((30 * side + x) * 4, (30 * side + x) * 4 + 4)];
    expect(at(10)).toEqual([200, 0, 0, 255]);
    expect(at(50)[3]).toBe(0);
    expect(at(30)[1]).toBeLessThan(50);
  });
  it("drops specks and keeps two people", () => {
    const alpha = new Uint8Array(10_000);
    const block = (x: number, y: number, side: number) => { for (let at = 0; at < side * side; at++) alpha[(y + Math.floor(at / side)) * 100 + x + (at % side)] = 255; };
    block(5, 30, 40);
    block(60, 40, 25);
    block(90, 5, 3);
    const clean = tidy({ width: 100, height: 100, alpha }).alpha;
    expect(clean[40 * 100 + 20]).toBe(255);
    expect(clean[50 * 100 + 70]).toBe(255);
    expect(clean[6 * 100 + 91]).toBe(0);
  });
  it("brings back and removes what the brush paints", () => {
    const mask = { width: 100, height: 50, alpha: new Uint8Array(5000) };
    const kept = painted(mask, [{ keep: true, size: 0.1, points: [0.2, 0.5, 0.8, 0.5] }]);
    expect(kept.alpha[25 * 100 + 50]).toBe(255);
    expect(kept.alpha[2 * 100 + 50]).toBe(0);
    expect(painted(kept, [{ keep: false, size: 0.1, points: [0.5, 0.5] }]).alpha[25 * 100 + 50]).toBe(0);
    expect(mask.alpha[25 * 100 + 50]).toBe(0);
  });
});
