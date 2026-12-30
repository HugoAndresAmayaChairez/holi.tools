import { describe, expect, it } from "vitest";
import { segments } from "./path";
import { buildPdf } from "./pdf";
import type { Scene } from "./scene";

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-3);

describe("paths", () => {
  it("turns relative commands into absolute ones", () => {
    expect(segments("M1 1h2v-1l-1 1z m1 1h1")).toEqual([
      ["M", 1, 1], ["L", 3, 1], ["L", 3, 0], ["L", 2, 1], ["Z"], ["M", 2, 2], ["L", 3, 2],
    ]);
  });
  it("reads glued numbers and arc flags", () => {
    expect(segments("M.5.5L-1-2")).toEqual([["M", 0.5, 0.5], ["L", -1, -2]]);
    const glued = segments("M0 0a1 1 0 012 0");
    expect(glued.at(-1)?.slice(-2)).toEqual([2, 0]);
  });
  it("keeps every arc point on its circle", () => {
    const curves = segments("M1 0A1 1 0 1 1 -1 0").filter((part) => part[0] === "C") as number[][];
    expect(curves).toHaveLength(2);
    near(curves[0][5], 0);
    near(Math.abs(curves[0][6]), 1);
  });
  it("mirrors the control point of S", () => {
    expect(segments("M0 0C0 1 1 1 1 0S2 -1 2 0")[2]).toEqual(["C", 1, -1, 2, -1, 2, 0]);
  });
});

describe("pdf", () => {
  it("writes offsets that point at their objects", () => {
    const scene: Scene = {
      width: 10,
      height: 10,
      gradient: { kind: "radial", from: "#000000", to: "#ff0000", x: 0, y: 0, size: 10 },
      shapes: [{ d: "M0 0h1v1h-1z", x: 1, y: 1, k: 1, paint: "ink" }],
    };
    const bytes = buildPdf([100, 100], [{ items: [{ scene, x: 0, y: 0, width: 100 }], cuts: [] }], "Menú");
    const text = Buffer.from(bytes).toString("latin1");
    const table = text.slice(text.lastIndexOf("xref\n0 ")).split("\n").slice(3);
    table.filter((row) => row.endsWith("n ")).forEach((row, at) => {
      expect(text.slice(Number(row.slice(0, 10))).startsWith(`${at + 1} 0 obj`)).toBe(true);
    });
    expect(Number(/startxref\n(\d+)/.exec(text)?.[1])).toBe(text.lastIndexOf("xref\n0 "));
  });
});
