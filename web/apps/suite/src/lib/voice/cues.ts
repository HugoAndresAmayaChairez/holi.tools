import type { Word } from "./plan";

/** One subtitle: what is on screen at once. */
export interface Cue {
  id: number;
  start: number;
  end: number;
  /** Every word with its time, also the ones the person wrote. */
  words: Word[];
}
export const textOf = (cue: Pick<Cue, "words">): string => cue.words.map((word) => word.text).join(" ");

/** How much a subtitle holds: letters per line and lines. */
export interface Shape {
  letters: number;
  lines: number;
}
export type Length = "word" | "short" | "normal";
export const SHAPES: Record<Length, Shape> = {
  // Few big words, as in vertical videos.
  word: { letters: 16, lines: 1 },
  short: { letters: 30, lines: 1 },
  // What film subtitles use.
  normal: { letters: 42, lines: 2 },
};
const LONGEST = 6.5;
/** Seconds of quiet that end a sentence. */
const PAUSE = 0.7;
const ENDS = /[.!?…]["»”)]*$/;
const RESTS = /[,;:]["»”)]*$/;
/** Words that read badly at the end of a line. */
const LEADS = /^(a|al|con|de|del|e|el|en|la|las|lo|los|mi|no|o|para|por|que|se|sin|su|sus|tu|u|un|una|y|the|an|and|of|to|in|for|with|or|my|your|is)$/i;
const abbreviation = /^(sr|sra|dr|dra|lic|ing|mr|mrs|ms|etc|vs|p|ud|uds)\.$/i;

let last = 0;
export const newId = () => ++last;
const ended = (word: string) => ENDS.test(word) && !abbreviation.test(word);

/** Groups words into subtitles that can be read at ease. */
export function toCues(words: Word[], shape: Shape): Cue[] {
  const cues: Word[][] = [];
  let from = 0;
  words.forEach((word, at) => {
    const next = words[at + 1];
    if (next && !ended(word.text) && next.start - word.end <= PAUSE) return;
    cues.push(...share(words.slice(from, at + 1), shape));
    from = at + 1;
  });
  return settle(cues.map((list) => ({ id: newId(), start: list[0].start, end: list[list.length - 1].end, words: list })));
}

/** Adds what was just heard. Only the last sentence can still change, so the rest stays as it was. */
export function grow(cues: Cue[], fresh: Word[], shape: Shape): Cue[] {
  if (!fresh.length) return cues;
  let from = Math.max(0, cues.length - 1);
  for (; from > 0; from--) {
    const before = cues[from - 1].words[cues[from - 1].words.length - 1];
    if (ended(before.text) || cues[from].words[0].start - before.end > PAUSE) break;
  }
  return [...cues.slice(0, from), ...toCues([...cues.slice(from).flatMap((cue) => cue.words), ...fresh], shape)];
}

/** Splits a sentence in even parts, better at a comma and never after a loose article. */
function share(words: Word[], { letters, lines }: Shape): Word[][] {
  const room = letters * lines;
  const ends: number[] = [];
  words.reduce((sum, word, at) => (ends[at] = sum + word.text.length + 1), 0);
  const long = (a: number, b: number) => ends[b - 1] - (a ? ends[a - 1] : 0) - 1;
  const all = long(0, words.length);
  const time = words[words.length - 1].end - words[0].start;
  const aim = all / Math.max(Math.ceil(all / room), Math.ceil(time / LONGEST));
  // Cheapest way to reach each word, looking back only as far as a subtitle can go.
  const cost = [0];
  const back = [0];
  for (let b = 1; b <= words.length; b++) {
    cost[b] = Infinity;
    for (let a = b - 1; a >= 0; a--) {
      const size = long(a, b);
      if (a < b - 1 && (size > room || words[b - 1].end - words[a].start > LONGEST)) break;
      const last = words[b - 1].text;
      const seam = b === words.length ? 0 : RESTS.test(last) ? -0.12 : LEADS.test(last) ? 0.35 : 0;
      const total = cost[a] + ((size - aim) / room) ** 2 + 0.05 + seam;
      if (total < cost[b]) {
        cost[b] = total;
        back[b] = a;
      }
    }
  }
  const parts: Word[][] = [];
  for (let b = words.length; b > 0; b = back[b]) parts.unshift(words.slice(back[b], b));
  return parts;
}

/** Leaves each subtitle long enough to read, without stepping on the next. */
function settle(cues: Cue[]): Cue[] {
  cues.forEach((cue, at) => {
    const next = cues[at + 1]?.start ?? Infinity;
    const read = Math.max(1, textOf(cue).length / 17);
    cue.end = Math.min(Math.max(cue.end + 0.15, cue.start + read), Math.max(next, cue.start + 0.05), Math.max(cue.end + 0.15, cue.start) + 1.2);
    // A gap too short to notice only makes the text blink.
    if (next - cue.end < 0.25) cue.end = Math.max(next, cue.start + 0.05);
  });
  return cues;
}

/** Changes the text of a subtitle. Words that stay keep their time and new ones share what is left. */
export function rewrite(cue: Cue, text: string): Cue {
  const fresh = text.split(/\s+/).filter(Boolean);
  const old = cue.words;
  if (fresh.join(" ") === textOf(cue)) return cue;
  // The longest run of words in common, in order.
  const common = Array.from({ length: fresh.length + 1 }, () => new Uint16Array(old.length + 1));
  const same = (a: number, b: number) => plain(fresh[a]) === plain(old[b].text);
  for (let a = fresh.length - 1; a >= 0; a--) for (let b = old.length - 1; b >= 0; b--) common[a][b] = same(a, b) ? common[a + 1][b + 1] + 1 : Math.max(common[a + 1][b], common[a][b + 1]);
  const words: (Word | null)[] = [];
  for (let a = 0, b = 0; a < fresh.length; ) {
    if (b < old.length && same(a, b)) words.push({ ...old[b++], text: fresh[a++] });
    else if (b < old.length && common[a][b + 1] >= common[a + 1][b]) b++;
    else {
      words.push(null);
      a++;
    }
  }
  for (let at = 0; at < words.length; at++) {
    if (words[at]) continue;
    let stop = at;
    while (stop < words.length && !words[stop]) stop++;
    const from = words[at - 1]?.end ?? cue.start;
    const to = Math.max(from, words[stop]?.start ?? cue.end);
    const total = fresh.slice(at, stop).reduce((sum, word) => sum + word.length + 1, 0);
    let time = from;
    for (; at < stop; at++) {
      const end = time + ((to - from) * (fresh[at].length + 1)) / total;
      words[at] = { text: fresh[at], start: time, end };
      time = end;
    }
  }
  return { ...cue, words: words as Word[] };
}
const plain = (word: string) => word.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "") || word;

/** Splits a subtitle before its word number `at`. */
export function split(cue: Cue, at: number): Cue[] {
  const long = cue.end - cue.start;
  // Neither half may vanish, however short the subtitle already is.
  if (at <= 0 || at >= cue.words.length || long < 0.02) return [cue];
  const least = Math.min(0.05, long / 2);
  const middle = Math.min(Math.max(cue.words[at].start, cue.start + least), cue.end - least);
  return [{ ...cue, end: middle, words: cue.words.slice(0, at) }, { id: newId(), start: middle, end: cue.end, words: cue.words.slice(at) }];
}
export const join = (a: Cue, b: Cue): Cue => ({ ...a, end: Math.max(a.end, b.end), words: [...a.words, ...b.words] });

/** Moves a subtitle in time; its words go along. */
export function shift(cue: Cue, start: number, end: number): Cue {
  start = Math.max(0, start);
  end = Math.max(end, start + 0.1);
  const pace = (end - start) / Math.max(0.01, cue.end - cue.start);
  const move = (time: number) => start + (time - cue.start) * pace;
  return { ...cue, start, end, words: cue.words.map((word) => ({ ...word, start: move(word.start), end: move(word.end) })) };
}

/** The same words in subtitles of another size. */
export const reshape = (cues: Cue[], shape: Shape): Cue[] => toCues(cues.flatMap((cue) => cue.words), shape);

export function at(cues: Cue[], time: number): Cue | undefined {
  let low = 0;
  let high = cues.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (cues[middle].end <= time) low = middle + 1;
    else if (cues[middle].start > time) high = middle - 1;
    else return cues[middle];
  }
  return undefined;
}

/** Two lines of about the same width read better than one full and one with a single word. */
export function wrap(words: string[], { letters, lines }: Shape): number[] {
  const width = (from: number, to: number) => words.slice(from, to).join(" ").length;
  if (lines < 2 || width(0, words.length) <= letters) return [words.length];
  let best = [words.length];
  let least = Infinity;
  for (let cut = 1; cut < words.length; cut++) {
    const a = width(0, cut);
    const b = width(cut, words.length);
    const cost = Math.max(a, b) + (LEADS.test(words[cut - 1]) ? 6 : 0) - (RESTS.test(words[cut - 1]) ? 5 : 0);
    if (cost < least) {
      least = cost;
      best = [cut, words.length];
    }
  }
  return best;
}
export function linesOf(cue: Cue, shape: Shape): Word[][] {
  let from = 0;
  return wrap(cue.words.map((word) => word.text), shape).map((to) => cue.words.slice(from, (from = to)));
}

/* ---------- files ---------- */
function stamp(seconds: number, dot: string): string {
  const all = Math.max(0, Math.round(seconds * 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(all / 3_600_000))}:${two(Math.floor(all / 60_000) % 60)}:${two(Math.floor(all / 1000) % 60)}${dot}${String(all % 1000).padStart(3, "0")}`;
}
const block = (cue: Cue, shape: Shape) => linesOf(cue, shape).map((line) => line.map((word) => word.text).join(" ")).join("\n");
const full = (cues: Cue[]) => cues.filter((cue) => cue.words.length);

export const toSrt = (cues: Cue[], shape: Shape): string =>
  full(cues).map((cue, at) => `${at + 1}\r\n${stamp(cue.start, ",")} --> ${stamp(cue.end, ",")}\r\n${block(cue, shape).replace("\n", "\r\n")}\r\n`).join("\r\n");
export const toVtt = (cues: Cue[], shape: Shape): string =>
  `WEBVTT\n\n${full(cues).map((cue) => `${stamp(cue.start, ".")} --> ${stamp(cue.end, ".")}\n${block(cue, shape).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}\n`).join("\n")}`;

/** Running text in paragraphs: a new one after a long pause, or at a sentence end once it is long. */
export function toText(cues: Cue[], times: boolean): string {
  const paragraphs: { start: number; words: string[]; long: number }[] = [];
  let before: Word | undefined;
  for (const word of cues.flatMap((cue) => cue.words)) {
    const now = paragraphs[paragraphs.length - 1];
    if (!now || !before || word.start - before.end > 2 || (ended(before.text) && now.long > 420)) paragraphs.push({ start: word.start, words: [word.text], long: word.text.length });
    else {
      now.words.push(word.text);
      now.long += word.text.length + 1;
    }
    before = word;
  }
  return `${paragraphs.map(({ start, words }) => (times ? `[${stamp(start, ".").slice(0, 8)}] ` : "") + words.join(" ")).join("\n\n")}\n`;
}
