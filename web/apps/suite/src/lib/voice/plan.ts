/** Decisions about sound that need neither a browser nor a model. */
export const RATE = 16_000;
/** The model hears 30 seconds at a time. */
export const LONGEST = 29 * RATE;
const SOONEST = 18 * RATE;
const STEP = RATE / 50;

function power(pcm: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += pcm[i] * pcm[i];
  return Math.sqrt(sum / Math.max(1, to - from));
}

/** Where to cut a long recording: the middle of its longest quiet moment, so no word is split. */
export function cutPoint(pcm: Float32Array): number {
  if (pcm.length <= LONGEST) return pcm.length;
  const levels: number[] = [];
  for (let at = SOONEST; at + STEP <= LONGEST; at += STEP) levels.push(power(pcm, at, at + STEP));
  const floor = [...levels].sort((a, b) => a - b)[Math.floor(levels.length / 20)];
  const quiet = Math.max(floor * 1.6, 0.0015);
  let best = { at: levels.indexOf(Math.min(...levels)), length: 1 };
  for (let at = 0; at < levels.length; at++) {
    let end = at;
    while (end < levels.length && levels[end] <= quiet) end++;
    // Later is better between equals: fewer pieces, more context.
    if (end - at >= best.length && end > at) best = { at, length: end - at };
    at = Math.max(at, end);
  }
  return SOONEST + Math.round((best.at + best.length / 2) * STEP);
}

/** Finds the holes in a recording from the time of each of its packets. */
export class Gaps {
  /** Seconds of sound, without holes, up to the last packet seen. */
  reached = 0;
  private before: number | null = null;
  private usual = 0;

  /** The hole just before this packet, if there is one: where it goes in the sound and how long it lasts. */
  next(time: number): { at: number; missing: number } | null {
    const step = this.before === null ? 0 : time - this.before;
    this.before = time;
    // Marks are rounded and packets vary a little; a hole is far longer than the packet before.
    if (this.usual && step > this.usual * 1.5 + 0.05) {
      this.reached += this.usual;
      return { at: this.reached, missing: step - this.usual };
    }
    if (step > 0) {
      this.usual = step;
      this.reached += step;
    }
    return null;
  }
}

/** All channels in one. When they cancel each other, as with a microphone wired backwards, the loudest speaks alone. */
export function blend(planes: Float32Array[], length: number, out: Float32Array): void {
  out.fill(0, 0, length);
  let loudest = planes[0];
  let most = 0;
  for (const plane of planes) {
    let energy = 0;
    for (let i = 0; i < length; i++) {
      out[i] += plane[i] / planes.length;
      energy += plane[i] * plane[i];
    }
    if (energy > most) {
      most = energy;
      loudest = plane;
    }
  }
  let left = 0;
  for (let i = 0; i < length; i++) left += out[i] * out[i];
  if (left < most * 0.05) out.set(loudest.subarray(0, length));
}

/** True when nobody could be speaking. Models invent words where there is only silence. */
export function silent(pcm: Float32Array): boolean {
  let loud = 0;
  for (let at = 0; at + STEP <= pcm.length; at += STEP) if (power(pcm, at, at + STEP) > 0.003 && ++loud >= 8) return false;
  return true;
}

/** Turns sound of any speed into 16 kHz, block by block, without the hiss of skipping samples. */
export class Resampler {
  private kept = new Float32Array(0);
  /** Position in the source of the first kept sample, and of the next one to write. */
  private base = 0;
  private next = 0;
  private readonly ratio: number;
  private readonly reach: number;
  private readonly table: Float32Array;
  private static readonly FINE = 64;
  private static readonly LOBES = 8;

  constructor(from: number) {
    this.ratio = from / RATE;
    const width = Math.max(1, this.ratio);
    this.reach = Math.ceil(Resampler.LOBES * width);
    // A sinc under a Hann window, read from a table.
    this.table = new Float32Array(this.reach * Resampler.FINE + 2);
    for (let i = 0; i < this.table.length; i++) {
      const x = i / Resampler.FINE / width;
      const window = x < Resampler.LOBES ? 0.5 + 0.5 * Math.cos((Math.PI * x) / Resampler.LOBES) : 0;
      this.table[i] = ((x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * window) / width;
    }
  }
  push(block: Float32Array, last = false): Float32Array {
    if (this.ratio === 1) return block;
    const { reach, ratio, table } = this;
    const all = new Float32Array(this.kept.length + block.length);
    all.set(this.kept);
    all.set(block, this.kept.length);
    const end = this.base + all.length;
    const stop = last ? end : end - reach;
    const out = new Float32Array(Math.max(0, Math.ceil(stop / ratio) - this.next));
    let made = 0;
    for (; this.next * ratio < stop; this.next++) {
      const at = this.next * ratio;
      const from = Math.max(this.base, Math.ceil(at - reach));
      const to = Math.min(end - 1, Math.floor(at + reach));
      let sum = 0;
      for (let i = from; i <= to; i++) sum += all[i - this.base] * table[Math.round(Math.abs(i - at) * Resampler.FINE)];
      out[made++] = sum;
    }
    const keep = Math.max(this.base, Math.floor(this.next * ratio) - reach);
    this.kept = all.slice(keep - this.base);
    this.base = keep;
    return out.subarray(0, made);
  }
}

export interface Word {
  text: string;
  start: number;
  end: number;
}

/** What these models say over music or silence, learned from subtitles of films and videos. */
const INVENTED = [
  /subt[ií]tulos (realizados|creados|hechos) por/i, /amara\.org/i, /^\W*¡?suscr[ií]bete( al canal)?!?\W*$/i, /^\W*gracias por ver( el v[ií]deo)?\W*$/i,
  /^\W*thanks for watching\W*$/i, /^\W*[[(♪].*[\])♪]\W*$/,
];

/** Drop inventions and endless repetition from what was heard in one piece. */
export function believable(words: Word[]): Word[] {
  const text = words.map((word) => word.text).join(" ");
  if (INVENTED.some((pattern) => pattern.test(text)) && words.length < 14) return [];
  const same = (a: number, b: number) => words[a]?.text.toLowerCase() === words[b]?.text.toLowerCase();
  const kept: Word[] = [];
  for (let at = 0; at < words.length; ) {
    let skip = 0;
    for (let size = 1; size <= 12 && !skip; size++) {
      let run = size;
      while (at + run < words.length && same(at + run, at + run - size)) run++;
      // People do say a word three or four times; models get stuck for dozens.
      if (run >= Math.max(size * 4, 10)) {
        kept.push(...words.slice(at, at + size));
        skip = run;
      }
    }
    if (!skip) kept.push(words[at]);
    at += skip || 1;
  }
  return kept;
}
