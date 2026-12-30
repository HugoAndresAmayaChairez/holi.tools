import type { Message } from "./parse";
import { BOLD, isLarge, type Line, type Typesetter } from "./type";

export interface Shape {
  /** Upright size in pixels. */
  width: number;
  height: number;
}
export interface Media {
  at: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Words {
  title: string;
  totals: string;
  people: string;
}
export interface Setup {
  paper: { width: number; height: number };
  /** Letter size in points. */
  size: number;
  me: string;
  names: boolean;
  shape(file: string): Shape | undefined;
  day(at: number): string;
  time(at: number): string;
  label(message: Message): string;
  edited: string;
  /** For a picture that does not open. */
  broken: string;
  words: Words;
}
/** Something that takes room on the page, from top to bottom. */
export interface Block {
  kind: "title" | "day" | "notice" | "bubble";
  /** Position of its first message. */
  at: number;
  mine: boolean;
  gap: number;
  width: number;
  /** Who wrote it, when the page has to say so. */
  who: string;
  /** The same, only where it is written: a new page repeats it. */
  name: string;
  lines: Line[];
  size: number;
  media: Media[];
  /** A row with an icon, for anything that is not a picture. */
  card: string;
  time: string;
  /** The time did not fit beside the last line. */
  low: boolean;
  /** Only emojis, shown large. */
  big: boolean;
}
export interface Part {
  block: Block;
  from: number;
  to: number;
  y: number;
  height: number;
}
export interface Page {
  parts: Part[];
}

export const MARGIN = { side: 42, top: 50, bottom: 44 };
export const LEAD = 1.36;
export const PAD = { x: 0.75, y: 0.5 };
/** Sizes relative to the letters. */
export const TIME = 0.72;
export const NAME = 0.88;
export const CARD = 3.4;
const LARGE = 2.8;

export const isPicture = ({ kind, missing }: Message) => !missing && (kind === "photo" || kind === "sticker" || kind === "video");

/** Where its text starts. */
export const topOf = (block: Block): number => {
  const { size } = block;
  if (block.kind !== "bubble") return size * 0.35;
  const media = block.media[0] ? block.media[0].y + block.media[0].height : 0;
  return media ? media + (block.lines.length ? size * 0.3 : 0) : size * PAD.y + (block.name ? size * NAME * 1.5 : 0) + (block.card ? size * CARD : 0);
};
/** Size of its letters and height of its lines. */
export const letters = (block: Block): number => block.size * (block.big ? LARGE : 1);
export const lead = (block: Block): number => letters(block) * (block.big ? 1.3 : LEAD);

export function layout(messages: Message[], type: Typesetter, setup: Setup): Page[] {
  return paginate(blocks(messages, type, setup), type, setup);
}

function blocks(messages: Message[], type: Typesetter, setup: Setup): Block[] {
  const { size } = setup;
  const room = setup.paper.width - MARGIN.side * 2;
  const wide = room * 0.74;
  const out: Block[] = [];
  const block = (kind: Block["kind"], at: number, lines: Line[], more: Partial<Block> = {}): Block => {
    const made: Block = { kind, at, mine: false, gap: size * 0.9, width: room, who: "", name: "", lines, size, media: [], card: "", time: "", low: false, big: false, ...more };
    out.push(made);
    return made;
  };
  block("title", 0, type.lines(setup.words.title, room / (size * 2), BOLD), { size: size * 2, gap: 0 });
  block("title", 0, type.lines(setup.words.totals, room / size, 0), { gap: size * 0.1 });
  if (setup.words.people) block("title", 0, type.lines(setup.words.people, room / size, 0), { gap: 0 });

  let day = "";
  let before = "";
  for (let at = 0; at < messages.length; at++) {
    const message = messages[at];
    const date = setup.day(message.at);
    if (date !== day) {
      day = date;
      before = "";
      block("day", at, type.lines(date, room / (size * 0.85), 0), { size: size * 0.85, gap: size * 1.5 });
    }
    if (!message.who) {
      before = "";
      block("notice", at, type.lines(message.text, wide / (size * 0.85), 0), { size: size * 0.85, gap: size * 0.7 });
      continue;
    }
    const mine = message.who === setup.me;
    const same = before === message.who;
    before = message.who;
    const name = setup.names && !mine && !same ? message.who : "";
    const made = block("bubble", at, [], { mine, name, who: setup.names && !mine ? message.who : "", gap: size * (same ? 0.25 : 0.8), time: message.edited ? `${setup.edited} ${setup.time(message.at)}` : setup.time(message.at) });
    const head = size * PAD.y + (name ? size * NAME * 1.5 : 0);
    let inner = name ? Math.min(wide, type.full(name, BOLD) * size * NAME) : 0;

    if (isPicture(message)) {
      const row = [at];
      const ratio = (n: number) => {
        const shape = setup.shape(messages[n].file!) ?? (messages[n].kind === "video" ? { width: 4, height: 3 } : { width: 1, height: 1 });
        return Math.min(4, Math.max(0.3, shape.width / shape.height));
      };
      let sum = ratio(at);
      // Photos sent together share a row, whole and at the same height.
      while (!messages[at].text && message.kind !== "sticker" && at + 1 < messages.length && row.length < 3) {
        const next = messages[at + 1];
        if (!isPicture(next) || next.kind === "sticker" || next.who !== message.who || next.text || setup.time(next.at) !== setup.time(message.at) || setup.day(next.at) !== day || sum + ratio(at + 1) > 2.7) break;
        sum += ratio(++at);
        row.push(at);
      }
      const space = 3;
      const most = message.kind === "sticker" ? size * 9 : size * 21;
      const limit = wide - (row.length - 1) * space;
      const height = Math.min(most, Math.min(limit, row.length === 1 ? size * 26 : limit) / sum);
      let x = 0;
      for (const n of row) {
        const width = ratio(n) * height;
        made.media.push({ at: n, x, y: head, width, height });
        x += width + space;
      }
      inner = Math.max(inner, x - space);
    } else if (message.kind !== "text") {
      made.card = setup.label(message);
      inner = Math.max(inner, Math.min(wide, size * (CARD * 0.95) + Math.max(type.full(made.card), message.missing ? 0 : message.kind === "contact" ? 14 : 6) * size));
    }

    const timeWidth = type.width(made.time) * size * TIME;
    if (message.text) {
      const big = message.kind === "text" && isLarge(message.text);
      const each = big ? size * LARGE : size;
      // Under a photo, the text does not get wider than the photo unless it is a narrow one.
      const limit = made.media.length ? Math.max(inner, wide * 0.55) : wide;
      made.lines = type.lines(message.deleted ? setup.label(message) : message.text, limit / each);
      const longest = made.lines.reduce((most, line) => Math.max(most, line.width), 0) * each;
      const last = made.lines.at(-1)!;
      const beside = (last.back ? 0 : last.width * each) + size * 0.8 + timeWidth;
      made.low = !!last.back || big || beside > limit;
      inner = Math.max(inner, longest, made.low ? timeWidth : beside);
      made.big = big;
    } else made.low = true;
    made.width = Math.max(inner, timeWidth) + size * PAD.x * 2;
  }
  return out;
}

const endOf = (block: Block): number => {
  if (block.kind !== "bubble") return block.size * 0.35;
  return block.size * (block.low ? TIME * 1.5 : 0) + block.size * PAD.y;
};

function paginate(all: Block[], type: Typesetter, { paper }: Setup): Page[] {
  const pages: Page[] = [{ parts: [] }];
  const floor = paper.height - MARGIN.bottom;
  const full = floor - MARGIN.top;
  let y = MARGIN.top;
  const turn = () => {
    pages.push({ parts: [] });
    y = MARGIN.top;
  };
  for (const [n, block] of all.entries()) {
    const each = lead(block);
    let top = topOf(block);
    const end = endOf(block);
    const height = top + block.lines.length * each + end;
    const empty = () => !pages.at(-1)!.parts.length;
    if (!empty()) y += block.gap;
    // A date never stays alone at the bottom.
    const next = all[n + 1];
    const need = block.kind === "day" && next ? height + Math.min(full / 2, next.gap + topOf(next) + Math.min(next.lines.length, 3) * lead(next) + endOf(next)) : height;
    if (y + need <= floor) {
      pages.at(-1)!.parts.push({ block, from: 0, to: block.lines.length, y, height });
      y += height;
      continue;
    }
    const splits = block.lines.length >= 8;
    if (!empty() && (!splits || y + top + each * 3 + end > floor)) {
      turn();
      if (block.who && !block.name) {
        const room = block.size * NAME * 1.5;
        block.name = block.who;
        block.width = Math.max(block.width, Math.min(paper.width * 0.6, (type.full(block.who, BOLD) * NAME + PAD.x * 2 + 0.2) * block.size));
        for (const media of block.media) media.y += room;
        top += room;
      }
    }
    for (let from = 0; ; ) {
      const above = from ? block.size * PAD.y : top;
      const fits = Math.max(1, Math.floor((floor - y - above - end + 0.01) / each));
      // The last line does not cross to the next page alone.
      const left = block.lines.length - from;
      const to = from + (left - fits === 1 && fits > 2 ? fits - 1 : Math.min(left, fits));
      const size = above + (to - from) * each + (to === block.lines.length ? end : block.size * PAD.y);
      pages.at(-1)!.parts.push({ block, from, to, y, height: size });
      y += size;
      if (to === block.lines.length) break;
      from = to;
      turn();
    }
  }
  return pages;
}
