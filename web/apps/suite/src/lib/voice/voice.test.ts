import { describe, expect, it } from "vitest";
import { at, grow, join, linesOf, reshape, rewrite, SHAPES, shift, split, textOf, toCues, toSrt, toText, toVtt } from "./cues";
import { believable, blend, cutPoint, Gaps, LONGEST, RATE, Resampler, silent, type Word } from "./plan";

/** Words of a third of a second each; "|" is a pause of a second. */
function said(text: string): Word[] {
  let time = 0;
  return text.split(" ").flatMap((word) => {
    if (word === "|") {
      time += 1;
      return [];
    }
    const start = time;
    time += 0.33;
    return [{ text: word, start, end: time - 0.03 }];
  });
}
const tone = (seconds: number, rate: number, pitch: number, loud = 0.5) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => loud * Math.sin((2 * Math.PI * pitch * i) / rate));
const level = (pcm: Float32Array) => Math.sqrt(pcm.reduce((sum, value) => sum + value * value, 0) / pcm.length);

describe("subtitles", () => {
  const words = said("Hola, buenas tardes a todos. Hoy vamos a hablar de las ventas de la tienda, que subieron mucho durante el mes de diciembre gracias a los clientes. | Empezamos");
  it("fit their shape, in order and without overlaps", () => {
    for (const shape of Object.values(SHAPES)) {
      const cues = toCues(words, shape);
      expect(cues.flatMap((cue) => cue.words)).toEqual(words);
      cues.forEach((cue, place) => {
        expect(textOf(cue).length).toBeLessThanOrEqual(shape.letters * shape.lines);
        expect(linesOf(cue, shape).length).toBeLessThanOrEqual(shape.lines);
        expect(cue.end).toBeGreaterThan(cue.start);
        if (place) expect(cue.start).toBeGreaterThanOrEqual(cues[place - 1].end);
      });
    }
  });
  it("end with sentences and pauses, not with articles", () => {
    const cues = toCues(words, SHAPES.normal);
    expect(textOf(cues[0])).toBe("Hola, buenas tardes a todos.");
    expect(textOf(cues[cues.length - 1])).toBe("Empezamos");
    for (const cue of toCues(words, SHAPES.short)) expect(textOf(cue)).not.toMatch(/ (de|la|a|los|el)$/);
  });
  it("keep the time of words that stay after an edit", () => {
    const [cue] = toCues(said("Me llamo Ugo Amalla y vivo en Monterrey"), SHAPES.normal);
    const fixed = rewrite(cue, "Me llamo Hugo Amaya y vivo en Monterrey");
    expect(fixed.words[0]).toEqual(cue.words[0]);
    expect(fixed.words[7]).toEqual(cue.words[7]);
    expect(fixed.words[2].start).toBeCloseTo(cue.words[1].end);
    expect(fixed.words[3].end).toBeCloseTo(cue.words[4].start);
    expect(rewrite(cue, "").words).toEqual([]);
    const all = rewrite(cue, "Otra cosa distinta");
    expect(all.words[0].start).toBe(cue.start);
    expect(all.words[2].end).toBeCloseTo(cue.end);
  });
  it("split, join and move", () => {
    const [cue] = toCues(said("uno dos tres cuatro"), SHAPES.normal);
    const [a, b] = split(cue, 2);
    expect([textOf(a), textOf(b)]).toEqual(["uno dos", "tres cuatro"]);
    expect(a.end).toBe(b.start);
    expect(textOf(join(a, b))).toBe(textOf(cue));
    expect(split(cue, 0)).toEqual([cue]);
    const moved = shift(cue, 10, 12);
    expect(moved.words[0].start).toBeCloseTo(10);
    expect(at([a, b], b.start)).toBe(b);
    expect(at([a, b], 99)).toBeUndefined();
    expect(reshape([a, b], SHAPES.normal).map(textOf)).toEqual(["uno dos tres cuatro"]);
  });
  it("never lose their length, however often they are split", () => {
    let cue = { id: 1, start: 5, end: 5.1, words: said("a b c d e f g") };
    for (let times = 0; times < 6; times++) {
      const [a, b] = split(cue, 1);
      expect(a.end).toBeGreaterThan(a.start);
      if (!b) break;
      expect(b.end).toBeGreaterThan(b.start);
      cue = b;
    }
  });
  it("grow piece by piece into the same text", () => {
    const plain = (cues: ReturnType<typeof toCues>) => cues.map(({ start, end, words }) => ({ start, end, words }));
    for (const shape of Object.values(SHAPES)) for (const size of [1, 4, 9]) {
      let cues: ReturnType<typeof toCues> = [];
      for (let at = 0; at < words.length; at += size) cues = grow(cues, words.slice(at, at + size), shape);
      expect(plain(cues)).toEqual(plain(toCues(words, shape)));
    }
  });
  it("become files", () => {
    const cues = [{ id: 1, start: 3661.5, end: 3663.0004, words: [{ text: "A<b", start: 3661.5, end: 3662 }] }];
    expect(toSrt(cues, SHAPES.normal)).toBe("1\r\n01:01:01,500 --> 01:01:03,000\r\nA<b\r\n");
    expect(toVtt(cues, SHAPES.normal)).toBe("WEBVTT\n\n01:01:01.500 --> 01:01:03.000\nA&lt;b\n");
    expect(toText(cues, true)).toBe("[01:01:01] A<b\n");
  });
});

describe("sound", () => {
  it("is cut in silence", () => {
    const pcm = tone(40, RATE, 200);
    pcm.fill(0, 24 * RATE, 24.6 * RATE);
    expect(cutPoint(pcm) / RATE).toBeCloseTo(24.3, 1);
    expect(cutPoint(tone(40, RATE, 200))).toBeLessThanOrEqual(LONGEST);
    expect(cutPoint(tone(5, RATE, 200))).toBe(5 * RATE);
  });
  it("survives channels that cancel each other", () => {
    const voice = tone(0.1, RATE, 200);
    const out = new Float32Array(voice.length);
    blend([voice, voice.map((value) => -value)], voice.length, out);
    expect(level(out)).toBeCloseTo(level(voice), 3);
    blend([voice, voice], voice.length, out);
    expect(level(out)).toBeCloseTo(level(voice), 3);
    blend([voice, new Float32Array(voice.length)], voice.length, out);
    expect(level(out)).toBeCloseTo(level(voice) / 2, 3);
  });
  it("finds where a recording was paused", () => {
    const gaps = new Gaps();
    const times = Array.from({ length: 200 }, (_, i) => Math.round((i * 0.02 + (i >= 100 ? 5 : 0) + (i >= 150 ? 60 : 0)) * 1000) / 1000);
    const holes = times.map((time) => gaps.next(time)).filter((hole) => hole !== null);
    expect(holes.map(({ at }) => at.toFixed(2))).toEqual(["2.00", "3.00"]);
    expect(holes.map(({ missing }) => missing.toFixed(2))).toEqual(["5.00", "60.00"]);
  });
  it("knows silence", () => {
    expect(silent(new Float32Array(RATE))).toBe(true);
    expect(silent(tone(1, RATE, 200, 0.05))).toBe(false);
  });
  it("changes speed in blocks and drops what 16 kHz cannot hold", () => {
    const run = (pcm: Float32Array, rate: number) => {
      const resampler = new Resampler(rate);
      const out: number[] = [];
      for (let from = 0; from < pcm.length; from += 1024) out.push(...resampler.push(pcm.subarray(from, from + 1024)));
      out.push(...resampler.push(new Float32Array(0), true));
      return Float32Array.from(out);
    };
    for (const rate of [44_100, 48_000, 8000]) {
      const out = run(tone(1, rate, 440), rate);
      expect(out.length).toBe(RATE);
      const wanted = tone(1, RATE, 440);
      const middle = out.slice(400, -400).map((value, i) => value - wanted[i + 400]);
      expect(level(middle)).toBeLessThan(0.01);
    }
    expect(level(run(tone(1, 48_000, 11_000), 48_000).slice(400, -400))).toBeLessThan(0.01);
  });
  it("does not believe inventions", () => {
    expect(believable(said("Subtítulos realizados por la comunidad de Amara.org"))).toEqual([]);
    expect(believable(said("sí sí sí claro")).length).toBe(4);
    expect(believable(said(`bueno ${"no lo sé ".repeat(20).trim()} adiós`)).map((word) => word.text).join(" ")).toBe("bueno no lo sé adiós");
  });
});
