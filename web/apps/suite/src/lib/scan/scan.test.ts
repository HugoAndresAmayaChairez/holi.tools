import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { clean, pack } from "./clean";
import { findPage, type Pixels } from "./detect";
import { convex, FULL, moveCorner, pageOf, pixelsOf, ratioOf, squareTo, turnQuad, type Point, type Quad } from "./geometry";
import { buildPdf } from "./pdf";
import { flow, tidy, type Row } from "./read";
import { warp } from "./warp";

/** A photo of a table with, if given, a sheet on it. Light falls from the left. */
function scene(width: number, height: number, quad: Quad | null, paper = 225, table = 90): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  const inside = (x: number, y: number) =>
    !!quad && quad.every((a, at) => {
      const b = quad[(at + 1) % 4];
      return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
    });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const grain = ((x * 7919 + y * 104729) % 13) - 6;
      const page = inside((x + 0.5) / width, (y + 0.5) / height);
      const print = page && inside(((x + 0.5) / width - 0.5) * 1.25 + 0.5, ((y + 0.5) / height - 0.5) * 1.25 + 0.5) && y % 12 < 3 && x % 5 < 3 ? -90 : 0;
      data.fill(((page ? paper : table) + print + grain) * (1 - (0.35 * x) / width), at, at + 3);
      data[at + 3] = 255;
    }
  return { data, width, height };
}
const off = (a: Quad, b: Quad) => Math.max(...a.map((point, at) => Math.hypot(point.x - b[at].x, point.y - b[at].y)));

describe("finding the sheet", () => {
  const tilted: Quad = [{ x: 0.2, y: 0.16 }, { x: 0.78, y: 0.1 }, { x: 0.88, y: 0.86 }, { x: 0.12, y: 0.9 }];
  it("finds a tilted sheet full of print", () => {
    const found = findPage(scene(270, 360, tilted));
    expect(found).not.toBeNull();
    expect(off(found!.quad, tilted)).toBeLessThan(0.015);
  });
  it("finds white paper on a light table", () => {
    const found = findPage(scene(270, 360, tilted, 232, 200));
    expect(off(found!.quad, tilted)).toBeLessThan(0.02);
  });
  it("finds a sheet that runs out of the photo", () => {
    const cut: Quad = [{ x: 0.15, y: 0 }, { x: 0.85, y: 0 }, { x: 0.88, y: 0.8 }, { x: 0.12, y: 0.82 }];
    expect(off(findPage(scene(270, 360, cut))!.quad, cut)).toBeLessThan(0.03);
  });
  it("does not make one up", () => {
    expect(findPage(scene(270, 360, null))).toBeNull();
  });
});

describe("geometry", () => {
  /** Photograph a flat sheet with a pinhole camera. */
  function shot(width: number, height: number, tilt: number, turn: number): Quad {
    const photo = { width: 3000, height: 4000 };
    const lens = 3200;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]): Point => {
      const x = (sx * width) / 2;
      const y = (sy * height) / 2;
      const y1 = y * Math.cos(tilt);
      const z1 = y * Math.sin(tilt);
      const x1 = x * Math.cos(turn) + z1 * Math.sin(turn);
      const z = 420 - x * Math.sin(turn) + z1 * Math.cos(turn);
      return { x: (lens * x1) / z / photo.width + 0.5, y: (lens * y1) / z / photo.height + 0.5 };
    }) as Quad;
  }
  it("knows the real shape of a sheet seen at an angle", () => {
    for (const [tilt, turn] of [[0, 0], [0.5, 0], [0.4, 0.3], [-0.3, 0.5]])
      expect(ratioOf(shot(216, 279, tilt, turn), { width: 3000, height: 4000 })).toBeCloseTo(216 / 279, 1);
  });
  it("gives letter and A4 their exact size", () => {
    expect(pageOf(0.76, "auto").height).toBe(279.4);
    expect(pageOf(1.42, "auto")).toEqual({ width: 297, height: 210 });
    expect(pageOf(0.3, "auto").width / pageOf(0.3, "auto").height).toBeCloseTo(0.3);
    expect(pageOf(1.2, "letter")).toEqual({ width: 279.4, height: 215.9 });
  });
  it("never invents pixels", () => {
    expect(pixelsOf(FULL, { width: 850, height: 1100 }, { width: 215.9, height: 279.4 }, 5000).height).toBeLessThanOrEqual(1101);
  });
  it("maps the square to the corners", () => {
    const quad: Quad = [{ x: 3, y: 2 }, { x: 90, y: 12 }, { x: 80, y: 95 }, { x: 8, y: 70 }];
    const [a, b, c, d, e, f, g, h] = squareTo(quad);
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], at) => {
      const w = g * u + h * v + 1;
      expect((a * u + b * v + c) / w).toBeCloseTo(quad[at].x);
      expect((d * u + e * v + f) / w).toBeCloseTo(quad[at].y);
    });
  });
  it("does not let a corner fold the page", () => {
    expect(moveCorner(FULL, 0, { x: 0.9, y: 0.9 })).toBe(FULL);
    expect(convex(moveCorner(FULL, 0, { x: 0.2, y: 0.1 }))).toBe(true);
    expect(turnQuad(turnQuad(turnQuad(turnQuad(FULL))))).toEqual(FULL);
  });
});

describe("cleaning", () => {
  const photo = scene(240, 320, FULL);
  const mean = (page: Pixels, column: number) => {
    let sum = 0;
    let all = 0;
    for (let y = 5; y < page.height; y += 12, all++) sum += page.data[(y * page.width + column) * 4];
    return sum / all;
  };
  it("makes paper white on the lit and the dark side", () => {
    const page = warp(photo, FULL, { width: 240, height: 320 });
    for (const look of ["color", "gray", "ink"] as const) {
      const done = clean(page, look, 50);
      expect(mean(done, 20), look).toBeGreaterThan(245);
      expect(mean(done, 220), look).toBeGreaterThan(245);
    }
  });
  it("packs one bit per pixel", () => {
    const data = new Uint8ClampedArray(9 * 4).fill(255);
    data.fill(0, 4, 8);
    expect([...pack({ data, width: 9, height: 1 })]).toEqual([0b10111111, 0b10000000]);
  });
});

describe("saving and reading", () => {
  it("writes a PDF with the size of the paper", async () => {
    const words = [{ text: "año ✓", x: 0.1, y: 0.1, width: 0.2, height: 0.03 }];
    const page = { page: { width: 215.9, height: 279.4 }, size: { width: 8, height: 1 }, bytes: new Uint8Array(8), bits: 1 as const, gray: true, words };
    const pdf = await PDFDocument.load(await buildPdf([page, { ...page, words: undefined }], "Prueba"), { updateMetadata: false });
    expect(pdf.getPageCount()).toBe(2);
    expect(Math.round(pdf.getPage(0).getWidth())).toBe(612);
    expect(pdf.getTitle()).toBe("Prueba");
  });
  const row = (text: string, starts: number[], end: number): Row => {
    const words = text.split(" ").map((word, at) => ({ text: word, bbox: { x0: starts[at], x1: (starts[at + 1] ?? end + 5) - 5, y0: 0, y1: 20 } }));
    return { text: `${text}\n`, words, bbox: { x0: starts[0], x1: end, y0: 0, y1: 20 } };
  };
  it("joins the lines of a paragraph but not those of a list", () => {
    expect(flow([row("uno dos tres pala-", [0, 100, 200, 300], 400), row("bra final.", [0, 100], 200)])).toBe("uno dos tres palabra final.");
    expect(flow([row("uno dos tres cuatro", [0, 100, 200, 300], 400), row("cinco", [0], 90)])).toBe("uno dos tres cuatro cinco");
    expect(flow([row("a b c d", [0, 50, 100, 150], 200), row("e f g h", [0, 100, 200, 300], 400)])).toBe("a b c d\ne f g h");
    expect(tidy("a  \n\n\n\nb\n")).toBe("a\n\nb");
  });
});
