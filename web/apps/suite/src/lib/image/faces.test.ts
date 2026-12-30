import { describe, expect, it } from "vitest";
import { coverOf, hides, type Face } from "./faces";

const face = { box: { x: 0.4, y: 0.3, width: 0.2, height: 0.3 } } as Face;

describe("a cover over a face", () => {
  it("hides it as it is made, or a little moved", () => {
    const cover = coverOf(face);
    expect(hides(cover, face)).toBe(true);
    expect(hides({ ...cover, x: cover.x + 0.01 }, face)).toBe(true);
  });
  it("no longer hides it when it gets smaller from the same corner", () => {
    const cover = coverOf(face);
    expect(hides({ ...cover, width: cover.width / 2 }, face)).toBe(false);
    expect(hides({ ...cover, height: cover.height / 2 }, face)).toBe(false);
  });
  it("counts faces at the edge of the photo", () => {
    const edge = { box: { x: -0.05, y: 0.8, width: 0.2, height: 0.3 } } as Face;
    expect(hides(coverOf(edge), edge)).toBe(true);
  });
});
