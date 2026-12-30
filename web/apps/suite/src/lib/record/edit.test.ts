import { describe, expect, it } from "vitest";
import { bubble, clock, cover, cut, fitSize, kept, length, newEdit, pauses, playable, restore, trim, untouched, videoRate } from "./edit";

const edit = newEdit("both", 10);

describe("cuts", () => {
  it("keeps everything at first", () => expect(kept(edit)).toEqual([[0, 10]]));
  it("takes a piece out and gives it back", () => {
    const less = cut(edit, [2, 4])!;
    expect(kept(less)).toEqual([[0, 2], [4, 10]]);
    expect(length(kept(less))).toBe(8);
    expect(kept(restore(less, 3))).toEqual([[0, 10]]);
  });
  it("joins cuts that touch and leaves the first edit alone", () => {
    const first = cut(edit, [2, 4])!;
    expect(cut(first, [3, 6], [6.02, 7])!.cuts).toEqual([[2, 7]]);
    expect(first.cuts).toEqual([[2, 4]]);
  });
  it("refuses to take everything out", () => {
    expect(cut(edit, [0, 10])).toBeNull();
    expect(cut(cut(edit, [0, 5])!, [4, 10])).toBeNull();
  });
  it("trims the ends without crossing them", () => {
    const less = trim(cut(edit, [1, 3])!, "from", 2, 10)!;
    expect(kept(less)).toEqual([[3, 10]]);
    expect(trim(edit, "to", 99, 10)!.to).toBe(10);
    expect(trim(edit, "from", 99, 10)!.from).toBeCloseTo(9.9);
  });
  it("keeps a cut when an end passes over it and comes back", () => {
    const less = cut(edit, [1, 3], [7, 8])!;
    const back = trim(trim(less, "from", 5, 10)!, "from", 0, 10)!;
    expect(kept(back)).toEqual(kept(less));
    const short = trim(less, "to", 0.8, 10)!;
    expect(kept(short)).toEqual([[0, 0.8]]);
    expect(kept(trim(short, "to", 10, 10)!)).toEqual(kept(less));
  });
  it("jumps over cuts while playing", () => {
    const ranges = kept(cut(edit, [2, 4])!);
    expect(playable(ranges, 1)).toBe(1);
    expect(playable(ranges, 2.5)).toBe(4);
    expect(playable(ranges, 10)).toBeNull();
  });
});

describe("pauses", () => {
  const talk = (...parts: [level: number, seconds: number][]) => parts.flatMap(([level, seconds]) => Array<number>(seconds * 20).fill(level));
  it("finds long pauses and leaves air next to the words", () => {
    const [first, ...rest] = pauses(talk([0.4, 2], [0.002, 2], [0.4, 2], [0.002, 0.5], [0.4, 1]), 0.05);
    expect(rest).toEqual([]);
    expect(first[0]).toBeCloseTo(2.2);
    expect(first[1]).toBeCloseTo(3.8);
  });
  it("keeps what sounds on the screen while nobody speaks", () => {
    const voice = talk([0.4, 2], [0.002, 4], [0.4, 2]);
    expect(pauses(voice, 0.05, talk([0, 2], [0.2, 4], [0, 2]))).toEqual([]);
    expect(pauses(voice, 0.05, talk([0, 8]))).toHaveLength(1);
  });
  it("removes the silence at both ends", () => {
    const found = pauses(talk([0, 1], [0.4, 3], [0, 1]), 0.05);
    expect(found[0][0]).toBe(0);
    expect(found[1][1]).toBeCloseTo(5);
  });
  it("does nothing when nobody speaks", () => expect(pauses(talk([0.001, 5]), 0.05)).toEqual([]));
});

describe("picture", () => {
  it("keeps the camera inside at every corner and shape", () => {
    for (const shape of ["circle", "square", "wide"] as const)
      for (const [w, h] of [[1920, 1080], [600, 1300]])
        for (const x of [0, 1]) {
          const box = bubble({ ...edit.cam, shape, x, y: x, size: 0.6 }, w, h, 16 / 9);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x + box.w).toBeLessThanOrEqual(w);
          expect(box.y + box.h).toBeLessThanOrEqual(h);
        }
  });
  it("crops to the middle", () => expect(cover(1600, 900, 1)).toEqual([350, 0, 900, 900]));
  it("gives even sizes and never enlarges", () => {
    expect(fitSize(1919, 1079, 0)).toEqual([1920, 1080]);
    expect(fitSize(2560, 1440, 720)).toEqual([1280, 720]);
    expect(fitSize(640, 480, 1080)).toEqual([640, 480]);
    expect(fitSize(1080, 2400, 720)).toEqual([720, 1600]);
  });
  it("gives more bits to better quality", () => {
    expect(videoRate(1920, 1080, 30, "light")).toBeLessThan(videoRate(1920, 1080, 30, "good"));
    expect(videoRate(1920, 1080, 60)).toBeGreaterThan(videoRate(1920, 1080, 30));
  });
  it("copies the picture only when nothing changes it", () => {
    const plain = newEdit("screen", 10);
    expect(untouched(plain, "screen", false)).toBe(true);
    expect(untouched(plain, "screen", true)).toBe(false);
    expect(untouched({ ...plain, size: 720 }, "screen", false)).toBe(false);
    expect(untouched(cut(plain, [1, 2])!, "screen", false)).toBe(false);
    expect(untouched(edit, "both", false)).toBe(false);
  });
});

it("writes times", () => {
  expect(clock(75)).toBe("1:15");
  expect(clock(3661)).toBe("1:01:01");
  expect(clock(59.97, true)).toBe("1:00.0");
  expect(clock(5.25, true)).toBe("0:05.3");
});
