/** What a person decides about a recording. No browser APIs here, so all of it is tested. */
export type Mode = "screen" | "both" | "camera" | "voice";
export type Part = "screen" | "self";
export type Range = [from: number, to: number];
export type Shape = "circle" | "square" | "wide";
export type VideoFormat = "mp4" | "webm";
export type AudioFormat = "mp3" | "m4a" | "wav";
export type Quality = "light" | "good" | "best";

export interface Edit {
  /** Seconds of the recording that stay, before the cuts. */
  from: number;
  to: number;
  /** Pieces taken out, sorted and apart. They stay when the ends pass over them, so moving an end back does not undo a cut. */
  cuts: Range[];
  /** `x` and `y` go from 0 to 1 over the free space, so 0 and 1 are the corners. */
  cam: { on: boolean; x: number; y: number; size: number; shape: Shape; mirror: boolean };
  voice: number;
  sound: number;
  format: VideoFormat | AudioFormat;
  /** Longest allowed short side in pixels; 0 keeps the recorded size. */
  size: 0 | 1080 | 720;
  quality: Quality;
}

/** The shortest thing worth keeping, in seconds. */
export const LEAST = 0.1;

export const newEdit = (mode: Mode, seconds: number): Edit => ({
  from: 0,
  to: seconds,
  cuts: [],
  cam: { on: mode === "both", x: 1, y: 1, size: 0.3, shape: "circle", mirror: mode !== "screen" },
  voice: 1,
  sound: 1,
  format: mode === "voice" ? "mp3" : "mp4",
  size: 0,
  quality: "good",
});

/** What is left to play, in order. */
export function kept({ from, to, cuts }: Pick<Edit, "from" | "to" | "cuts">): Range[] {
  const out: Range[] = [];
  let at = from;
  for (const [start, end] of cuts) {
    if (start >= to) break;
    if (start > at) out.push([at, start]);
    at = Math.max(at, end);
  }
  if (at < to) out.push([at, to]);
  return out;
}
export const length = (ranges: Range[]): number => ranges.reduce((sum, [from, to]) => sum + to - from, 0);

function join(cuts: Range[]): Range[] {
  const joined: Range[] = [];
  for (const [from, to] of cuts.sort((a, b) => a[0] - b[0])) {
    const last = joined.at(-1);
    // A sliver between two cuts would only flash by.
    if (last && from - last[1] < 0.05) last[1] = Math.max(last[1], to);
    else joined.push([from, to]);
  }
  return joined;
}
/** Take pieces out. Returns null when nothing would be left. */
export function cut(edit: Edit, ...pieces: Range[]): Edit | null {
  const inside = pieces.map(([from, to]): Range => [Math.max(from, edit.from), Math.min(to, edit.to)]).filter(([from, to]) => to - from > 0.001);
  const next = { ...edit, cuts: join([...edit.cuts.map(([a, b]): Range => [a, b]), ...inside]) };
  return length(kept(next)) < LEAST - 0.001 ? null : next;
}
export const restore = (edit: Edit, at: number): Edit => ({ ...edit, cuts: edit.cuts.filter(([from, to]) => at < from || at > to) });
/** Move one end of the recording. Returns null when nothing would be left. */
export function trim(edit: Edit, end: "from" | "to", at: number, seconds: number): Edit | null {
  const value = end === "from" ? Math.min(Math.max(0, at), edit.to - LEAST) : Math.max(Math.min(seconds, at), edit.from + LEAST);
  const next = { ...edit, [end]: value };
  return length(kept(next)) < LEAST - 0.001 ? null : next;
}

/** Where to go on playing from: past a cut, or null at the end. */
export function playable(ranges: Range[], at: number): number | null {
  for (const [from, to] of ranges) if (at < to - 0.01) return Math.max(from, at);
  return null;
}

/**
 * Pauses in a voice. `peaks` holds the loudest value of each `step` seconds.
 * What counts as silence depends on how loud this person speaks.
 * Where `other` can be heard, such as a video on the screen, there is no pause.
 */
export function pauses(peaks: ArrayLike<number>, step: number, other: ArrayLike<number> = [], longest = 0.9, air = 0.2): Range[] {
  const sorted = Float32Array.from(peaks).sort();
  const loud = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  if (loud < 0.01) return [];
  const floor = Math.min(0.05, Math.max(0.006, loud * 0.12));
  const out: Range[] = [];
  let start = -1;
  for (let at = 0; at <= peaks.length; at++) {
    if (at < peaks.length && peaks[at] < floor && !(other[at] >= 0.01)) {
      if (start < 0) start = at;
      continue;
    }
    if (start >= 0 && (at - start) * step >= longest) {
      // Leave a breath next to the words, but not at the very ends.
      out.push([start ? start * step + air : 0, at < peaks.length ? at * step - air : at * step]);
    }
    start = -1;
  }
  return out;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Corner radius. */
  r: number;
}
/** Place the camera over a picture. The preview and the exported video both use this. */
export function bubble(cam: Edit["cam"], width: number, height: number, ratio: number): Box {
  const short = Math.min(width, height);
  const side = cam.size * short;
  const w = Math.min(cam.shape === "wide" ? side * Math.max(ratio, 0.5) : side, width * 0.9);
  const h = cam.shape === "wide" ? w / Math.max(ratio, 0.5) : w;
  const gap = short * 0.03;
  return {
    x: gap + cam.x * (width - w - gap * 2),
    y: gap + cam.y * (height - h - gap * 2),
    w,
    h,
    r: cam.shape === "circle" ? w / 2 : Math.min(w, h) * 0.12,
  };
}
/** The middle of a picture with the proportion of another. */
export function cover(width: number, height: number, ratio: number): [x: number, y: number, w: number, h: number] {
  const w = Math.min(width, height * ratio);
  const h = Math.min(height, width / ratio);
  return [(width - w) / 2, (height - h) / 2, w, h];
}

/** Video encoders need even sides. A video is never enlarged. */
export function fitSize(width: number, height: number, size: number): [number, number] {
  const scale = size ? Math.min(1, size / Math.min(width, height)) : 1;
  const even = (side: number) => Math.max(2, Math.round((side * scale) / 2) * 2);
  return [even(width), even(height)];
}
const BITS: Record<Quality, number> = { light: 0.035, good: 0.09, best: 0.18 };
/** Bits per second for a picture of this size. */
export const videoRate = (width: number, height: number, fps: number, quality: Quality = "good"): number =>
  Math.round(Math.min(60e6, Math.max(400e3, width * height * Math.min(fps, 30 + (fps - 30) / 2) * BITS[quality])));
export const AUDIO_RATE: Record<Quality, number> = { light: 96e3, good: 160e3, best: 256e3 };

export const isAudio = (format: Edit["format"]): format is AudioFormat => format === "mp3" || format === "m4a" || format === "wav";

/** The recorded picture can go into the file untouched: faster and with nothing lost. */
export const untouched = (edit: Edit, mode: Mode, resized: boolean): boolean =>
  !isAudio(edit.format) &&
  !resized &&
  kept(edit).length === 1 &&
  kept(edit)[0][0] === 0 &&
  kept(edit)[0][1] === edit.to &&
  !edit.size &&
  edit.quality !== "light" &&
  !(mode === "both" && edit.cam.on) &&
  !(mode === "camera" && edit.cam.mirror);

/** 75 is 1:15; with tenths, 1:15.0. */
export function clock(seconds: number, tenths = false): string {
  const all = tenths ? Math.round(Math.max(0, seconds) * 10) / 10 : Math.floor(Math.max(0, seconds) + 0.001);
  const h = Math.floor(all / 3600);
  const m = Math.floor((all % 3600) / 60);
  const s = tenths ? (all % 60).toFixed(1).padStart(4, "0") : String(all % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
