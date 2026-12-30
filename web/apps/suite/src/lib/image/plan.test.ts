import { describe, expect, it } from "vitest";
import { bytes, centred, change, colorsOf, dragCrop, flip, formatOf, GOALS, goalOf, names, outputFormat, outputOf, seen, SOCIAL, turnRight, underWeight, unseen, UNTOUCHED, WHOLE } from "./plan";

const photo = { width: 4000, height: 3000 };

describe("size", () => {
  it("fits inside the limits and never grows", () => {
    expect(outputOf(photo, UNTOUCHED, { width: 1920, height: 1920 }).size).toEqual({ width: 1920, height: 1440 });
    expect(outputOf(photo, UNTOUCHED, { width: 0, height: 600 }).size).toEqual({ width: 800, height: 600 });
    expect(outputOf(photo, UNTOUCHED, { width: 9000, height: 0 }).size).toEqual(photo);
  });
  it("measures the crop on the turned photo", () => {
    const edit = { ...UNTOUCHED, turn: 1 as const, crop: { x: 0, y: 0, width: 1, height: 0.5 } };
    expect(outputOf(photo, edit, { width: 0, height: 0 }).size).toEqual({ width: 3000, height: 2000 });
  });
});

describe("crop", () => {
  it("centres a ratio", () => {
    const square = centred(photo, 1);
    expect(square.width * photo.width).toBeCloseTo(3000);
    expect(square.x).toBeCloseTo(0.125);
  });
  it("comes back after four turns and two flips", () => {
    const edit = { ...UNTOUCHED, crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.3 } };
    const around = [1, 2, 3, 4].reduce((now) => turnRight(now), edit);
    expect(around.turn).toBe(0);
    for (const key of ["x", "y", "width", "height"] as const) expect(around.crop[key]).toBeCloseTo(edit.crop[key]);
    expect(flip(flip(edit)).crop.x).toBeCloseTo(0.1);
  });
  it("stays inside the photo", () => {
    expect(dragCrop({ x: 0.5, y: 0.5, width: 0.4, height: 0.4 }, "", 5, -5)).toMatchObject({ x: 0.6, y: 0 });
    expect(dragCrop(WHOLE, "e", -5, 0).width).toBeCloseTo(0.03);
  });
  it("keeps the ratio from every grip", () => {
    const start = centred(photo, 1);
    for (const grip of ["n", "s", "e", "w", "ne", "nw", "se", "sw"]) {
      const made = dragCrop(start, grip, grip.includes("w") ? 0.2 : -0.2, grip.includes("n") ? 0.2 : -0.2, 1, photo);
      expect((made.width * 4000) / (made.height * 3000), grip).toBeCloseTo(1);
      expect(made.x, grip).toBeGreaterThanOrEqual(0);
      expect(made.y + made.height, grip).toBeLessThanOrEqual(1.000001);
    }
  });
});

describe("weight", () => {
  const weigh = async (quality: number, scale: number) => ({ size: quality * 1000 * scale * scale });
  it("finds the best quality below the limit", async () => {
    const found = await underWeight(70_000, weigh);
    expect(found.fits).toBe(true);
    expect(found.quality).toBeGreaterThan(65);
    expect(found.made.size).toBeLessThanOrEqual(70_000);
  });
  it("shrinks when no quality fits, and says when nothing does", async () => {
    expect(await underWeight(5_000, weigh)).toMatchObject({ fits: true });
    expect((await underWeight(5_000, weigh)).scale).toBeLessThan(1);
    expect((await underWeight(10, async () => ({ size: 5000 }))).fits).toBe(false);
  });
  it("keeps the size when it is a promise", async () => {
    expect(await underWeight(5_000, weigh, false)).toMatchObject({ scale: 1, quality: 30, fits: false });
  });
});

describe("words and names", () => {
  it("keeps or picks a format", () => {
    expect(formatOf("same", "image/png")).toBe("png");
    expect(formatOf("same", "image/gif")).toBe("png");
    expect(formatOf("same", "image/heic")).toBe("jpg");
    expect(formatOf("avif", "image/png")).toBe("avif");
  });
  it("recognises every goal", () => {
    for (const goal of GOALS) expect(goalOf(goal.settings)?.id).toBe(goal.id);
    expect(goalOf({ ...GOALS[0].settings, quality: 51 })).toBeUndefined();
  });
  it("never repeats a name", () => {
    expect(names([{ name: "a.png", format: "jpg" }, { name: "a.jpeg", format: "jpg" }, { name: "A.jpg", format: "jpg" }])).toEqual(["a.jpg", "a-2.jpg", "A-3.jpg"]);
  });
  it("says weights plainly", () => {
    expect(bytes(1_250_000)).toBe("1.3 MB");
    expect(change(1000, 280)).toBe("72 % menos");
    expect(change(1000, 1100)).toBe("10 % más");
    expect(colorsOf(100)).toBe(0);
    expect(colorsOf(99)).toBe(256);
  });
});

describe("tools over the photo", () => {
  it("leaves at the exact size a network asks for", () => {
    for (const { width, height } of SOCIAL) {
      const edit = { ...UNTOUCHED, size: { width, height }, crop: centred(photo, width / height) };
      const { from, size } = outputOf(photo, edit, { width: 100, height: 100 });
      expect(size).toEqual({ width, height });
      expect(from.width / from.height).toBeCloseTo(width / height, 1);
    }
  });
  it("follows a covered part through every turn and flip, like the crop does", () => {
    const part = { x: 0.1, y: 0.2, width: 0.3, height: 0.15 };
    let edit = { ...UNTOUCHED, crop: part };
    for (const step of [turnRight, flip, turnRight, turnRight, flip, turnRight]) {
      edit = { ...edit, ...step(edit) } as typeof edit;
      const now = seen(part, edit);
      for (const key of ["x", "y", "width", "height"] as const) {
        expect(now[key]).toBeCloseTo(edit.crop[key]);
        expect(unseen(now, edit)[key]).toBeCloseTo(part[key]);
      }
    }
  });
  it("only becomes PNG when the background is see-through", () => {
    const cut = { subject: "auto" as const, color: "", strokes: [] };
    expect(outputFormat("same", "image/jpeg", { cut })).toBe("png");
    expect(outputFormat("same", "image/jpeg", { cut: { ...cut, color: "#ffffff" } })).toBe("jpg");
    expect(outputFormat("jpg", "image/jpeg", { cut })).toBe("jpg");
  });
});
