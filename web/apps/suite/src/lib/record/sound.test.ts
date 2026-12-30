import { describe, expect, it } from "vitest";
import { fade, Feed, RATE, soften, type Block } from "./sound";

async function* blocks(rate: number, seconds: number, size: number, wrong = 0, start = 0): AsyncGenerator<Block> {
  for (let at = 0, n = 0; at < seconds * rate; at += size, n++) {
    const wave = Float32Array.from({ length: Math.min(size, seconds * rate - at) }, (_, i) => Math.sin(((at + i) / rate) * 2 * Math.PI * 220));
    yield { at: start + at / rate + (n % 2 ? wrong : 0), rate, left: wave, right: wave.slice() };
  }
}
async function read(feed: Feed, seconds: number, from = 0) {
  const out = new Float32Array(seconds * RATE);
  for (let at = 0; at < out.length; at += 4800) await feed.mix(out.subarray(at, at + 4800), new Float32Array(Math.min(4800, out.length - at)), from + at / RATE);
  return out;
}
const worst = (out: Float32Array, start = 0) => {
  let most = 0;
  for (let i = Math.ceil(start * RATE); i < out.length; i++) most = Math.max(most, Math.abs(out[i] - Math.sin((i / RATE - start) * 2 * Math.PI * 220)));
  return most;
};

describe("mix", () => {
  it("copies sound at the same rate", async () => expect(worst(await read(new Feed(blocks(RATE, 1, 960), 1), 1))).toBeLessThan(0.002));
  it("changes the rate without seams", async () => expect(worst(await read(new Feed(blocks(44100, 1, 1024), 1), 0.99))).toBeLessThan(0.05));
  it("glues blocks with rounded times", async () => expect(worst(await read(new Feed(blocks(RATE, 1, 960, 0.0005), 1), 0.99))).toBeLessThan(0.04));
  it("is silent before the sound begins and after it ends", async () => {
    const out = await read(new Feed(blocks(RATE, 0.5, 960, 0, 0.25), 1), 1);
    expect(out.subarray(0, 0.249 * RATE).every((value) => value === 0)).toBe(true);
    expect(out.subarray(0.751 * RATE).every((value) => value === 0)).toBe(true);
    expect(worst(out.subarray(0, 0.75 * RATE), 0.25)).toBeLessThan(0.002);
  });
  it("adds two tracks with their own volume", async () => {
    const out = new Float32Array(960);
    await new Feed(blocks(RATE, 1, 960), 0.5).mix(out, new Float32Array(960), 0);
    await new Feed(blocks(RATE, 1, 960), 1.5).mix(out, new Float32Array(960), 0);
    expect(out[50]).toBeCloseTo(2 * Math.sin((50 / RATE) * 2 * Math.PI * 220), 4);
  });
});
it("never goes past full scale", () => {
  const loud = Float32Array.of(0.5, 3, -3);
  soften(loud);
  expect(loud[0]).toBe(0.5);
  expect(Math.max(...loud)).toBeLessThanOrEqual(1);
  expect(Math.min(...loud)).toBeGreaterThanOrEqual(-1);
});
it("fades both ends", () => {
  const ones = new Float32Array(1000).fill(1);
  fade(ones, 0, 1000);
  expect([ones[0], ones[500], ones[999]]).toEqual([0, 1, 0]);
});
