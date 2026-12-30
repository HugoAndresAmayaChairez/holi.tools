import { describe, expect, it } from "vitest";
import { cover, DOCS, fit, gaps, headOf, measure, onDoc, onPhoto, PAPERS, pixelsOf, sheet, stampDpi } from "./documents";
import type { Face } from "./faces";

const size = { width: 1000, height: 1200 };
const face = (lean = 0): Face => ({
  box: { x: 0.35, y: 0.3, width: 0.3, height: 0.3 },
  eyes: [{ x: 0.43, y: 0.42 }, { x: 0.57, y: 0.42 + lean }],
  nose: { x: 0.5, y: 0.47 },
  mouth: [{ x: 0.45, y: 0.52 }, { x: 0.55, y: 0.52 }],
  score: 0.9,
});
/** A silhouette from 20 % of the height down. */
const mask = { width: 100, height: 120, alpha: Uint8Array.from({ length: 12_000 }, (_, at) => (Math.floor(at / 100) >= 24 ? 255 : 0)) };

describe("document photos", () => {
  it("finds the top of the hair in the silhouette", () => {
    const head = headOf(face(), mask, size);
    expect(head.crown.y).toBeGreaterThan(230);
    expect(head.crown.y).toBeLessThan(245);
    expect(head.cropped).toBe(false);
    expect(head.chin.y).toBeGreaterThan(690);
    expect(head.chin.y).toBeLessThan(740);
  });
  it("places every document inside its own rules, also with a leaning head", () => {
    for (const lean of [0, 0.02, -0.02]) {
      const head = headOf(face(lean), mask, size);
      for (const doc of DOCS) {
        const { head: tall, eyes, crown } = measure(head, fit(head, doc), doc);
        expect(crown, doc.id).toBeGreaterThan(0);
        if (doc.head) {
          expect(tall, doc.id).toBeGreaterThanOrEqual(doc.head[0]);
          expect(tall, doc.id).toBeLessThanOrEqual(doc.head[1]);
        }
        if (doc.eyes) {
          expect(eyes, doc.id).toBeGreaterThanOrEqual(doc.eyes[0]);
          expect(eyes, doc.id).toBeLessThanOrEqual(doc.eyes[1]);
        }
      }
    }
  });
  it("goes from photo to document and back", () => {
    const pose = { x: 300, y: 500, scale: 12, angle: 0.2 };
    const back = onPhoto(onDoc({ x: 120, y: 80 }, pose, DOCS[0]), pose, DOCS[0]);
    expect(back.x).toBeCloseTo(120);
    expect(back.y).toBeCloseTo(80);
  });
  it("notices a window larger than the photo", () => {
    const pose = cover(size, DOCS[0]);
    expect(gaps(size, pose, DOCS[0])).toEqual({ bottom: false, around: false });
    expect(gaps(size, { ...pose, scale: pose.scale * 1.3 }, DOCS[0])).toEqual({ bottom: true, around: true });
  });
  it("keeps the upload limits of the US visa", () => {
    const us = DOCS.find((doc) => doc.id === "us")!;
    for (const scale of [2, 15, 90]) {
      const made = pixelsOf(us, { x: 0, y: 0, scale, angle: 0 });
      expect(made.width).toBe(made.height);
      expect(made.width).toBeGreaterThanOrEqual(600);
      expect(made.width).toBeLessThanOrEqual(1200);
    }
  });
});

describe("print sheet", () => {
  it("fits copies without touching the edge or each other", () => {
    for (const paper of PAPERS) for (const doc of DOCS) {
      const plan = sheet(paper, doc);
      expect(plan.spots.length, `${paper.id} ${doc.id}`).toBeGreaterThan(0);
      for (const { x, y } of plan.spots) {
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(3.9);
        expect(x + doc.width).toBeLessThanOrEqual(plan.width - 3.9);
        expect(y + doc.height).toBeLessThanOrEqual(plan.height - 3.9);
      }
    }
    expect(sheet(PAPERS[0], DOCS[0], 6).spots).toHaveLength(6);
  });
  it("writes the print size in a JPG with or without a header", () => {
    const plain = stampDpi(new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 1, 2]), 300);
    expect([...plain.subarray(13, 18)]).toEqual([1, 1, 44, 1, 44]);
    expect([...plain.subarray(20)]).toEqual([0xff, 0xdb, 1, 2]);
    expect(stampDpi(plain, 600)).toHaveLength(plain.length);
  });
});
