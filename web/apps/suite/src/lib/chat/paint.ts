import { CARD, lead, letters, MARGIN, NAME, PAD, TIME, topOf, type Page, type Setup } from "./layout";
import type { Message } from "./parse";
import { BOLD, MONO, STRIKE, type Line, type Typesetter } from "./type";

/** The same drawing goes to the preview and to the PDF. The origin is the top left corner, in points. */
export interface Pen {
  box(x: number, y: number, width: number, height: number, radius: number, fill: string, edge?: string): void;
  shape(points: [number, number][], fill: string): void;
  text(x: number, y: number, words: string, size: number, style: number, color: string): void;
  /** Text that only the browser can draw; `y` is the base of the letters. */
  drawn(x: number, y: number, width: number, words: string, size: number, style: number, color: string): void;
  emoji(x: number, y: number, words: string, size: number): void;
  picture(file: string, x: number, y: number, width: number, height: number, radius: number): boolean;
  link(x: number, y: number, width: number, height: number, url: string): void;
}

export interface Theme {
  mine: string;
  other: string;
  edge?: string;
  names: string[];
}
const NAMES = ["#0f7a3d", "#a5310b", "#4b3fd0", "#0b63b5", "#a0246a", "#6b5200", "#00707a", "#7a3fb0"];
export const THEMES: Record<string, Theme> = {
  green: { mine: "#d9f5cf", other: "#f0eff4", names: NAMES },
  violet: { mine: "#e3e0fb", other: "#f3f2f0", names: NAMES },
  ink: { mine: "#ececec", other: "#ffffff", edge: "#8a8a8a", names: ["#17151f"] },
};
const INK = "#17151f";
const QUIET = "#5d596b";
const LINK = "#0b63b5";

export interface Scene {
  messages: Message[];
  setup: Setup;
  theme: Theme;
  people: Map<string, number>;
  /** What we learned from opening the file, such as how long it lasts. */
  detail(file: string): string;
}

export function paint(page: Page, number: number, pages: number, scene: Scene, type: Typesetter, pen: Pen): void {
  const { setup, messages, theme } = scene;
  const { width, height } = setup.paper;
  const room = width - MARGIN.side * 2;
  const right = (words: string, x: number, y: number, size: number, color: string) => pen.text(x - type.width(words) * size, y, words, size, 0, color);
  const small = 8;
  if (number > 1) {
    const [title] = type.lines(setup.words.title, (room * 0.7) / small);
    row(title, MARGIN.side, 30, small, QUIET);
    const top = messages[page.parts[0]?.block.at ?? 0];
    if (top) right(setup.day(top.at), width - MARGIN.side, 30, small, QUIET);
  }
  right(`${number} / ${pages}`, width - MARGIN.side, height - 22, small, QUIET);

  function row(line: Line, x: number, y: number, size: number, color: string, add = 0) {
    for (const run of line.runs) {
      const left = x + run.x * size;
      const wide = run.width * size;
      const style = run.style | add;
      const ink = run.url ? LINK : color;
      if (style & MONO) pen.box(left - 1, y - size * 0.86, wide + 2, size * 1.16, 2, "#17151f14");
      if (run.kind === "emoji") pen.emoji(left, y, run.text, size);
      else if (run.kind === "drawn") pen.drawn(left, y, wide, run.text, size, style, ink);
      else pen.text(left, y, run.text, size, style, ink);
      if (style & STRIKE) pen.box(left, y - size * 0.3, wide, size * 0.06, 0, ink);
      if (run.url) {
        pen.box(left, y + size * 0.14, wide, size * 0.05, 0, ink);
        pen.link(left, y - size, wide, size * 1.3, run.url);
      }
    }
  }

  for (const { block, from, to, y, height: tall } of page.parts) {
    const { size, kind } = block;
    const each = letters(block);
    const step = lead(block);
    const above = from ? size * PAD.y : topOf(block);
    const base = (n: number) => y + above + (n - from) * step + step / 2 + each * 0.35;
    if (kind !== "bubble") {
      const longest = Math.max(...block.lines.map((line) => line.width)) * size;
      if (kind === "day") pen.box((width - longest) / 2 - size, y, longest + size * 2, tall, tall / 2, theme.edge ? "#ffffff" : "#eeedf3", theme.edge);
      for (let n = from; n < to; n++) {
        const line = block.lines[n];
        const x = kind === "title" ? MARGIN.side : (width - line.width * size) / 2;
        row(line, x, base(n), size, kind === "title" && size > setup.size ? INK : QUIET, kind === "title" && size > setup.size ? BOLD : 0);
      }
      continue;
    }

    const message = messages[block.at];
    const left = block.mine ? width - MARGIN.side - block.width : MARGIN.side;
    const inside = left + size * PAD.x;
    const alone = block.media.length === 1 && message.kind === "sticker" && !message.text;
    if (!alone) pen.box(left, y, block.width, tall, size * 0.8, block.mine ? theme.mine : theme.other, theme.edge);
    if (!from && block.name) {
      const [line] = type.lines(block.name, (block.width - size) / (size * NAME));
      row(line, inside, y + size * PAD.y + size * NAME, size * NAME, theme.names[(scene.people.get(block.name) ?? 0) % theme.names.length], BOLD);
    }
    if (!from) for (const media of block.media) {
      const { file = "", kind: what } = messages[media.at];
      const x = inside + media.x;
      const top = y + media.y;
      const shown = pen.picture(file, x, top, media.width, media.height, what === "sticker" ? 0 : 4);
      if (!shown) {
        pen.box(x, top, media.width, media.height, 4, what === "video" ? "#3a3745" : "#d9d6e2");
        if (what !== "video") row(clip(type, setup.label(messages[media.at]), media.width / size / 0.85), x + 4, top + size * 1.2, size * 0.85, INK);
      }
      if (what === "video") {
        const r = Math.min(media.width, media.height) * 0.14;
        const [cx, cy] = [x + media.width / 2, top + media.height / 2];
        pen.box(cx - r, cy - r, r * 2, r * 2, r, "#17151fb8");
        pen.shape([[cx - r * 0.3, cy - r * 0.48], [cx + r * 0.52, cy], [cx - r * 0.3, cy + r * 0.48]], "#ffffff");
        const long = scene.detail(file);
        if (long) {
          const wide = type.width(long) * size * TIME;
          pen.box(x + 4, top + media.height - size * 1.3, wide + size * 0.7, size, size / 2, "#17151fb8");
          pen.text(x + 4 + size * 0.35, top + media.height - size * 0.55, long, size * TIME, 0, "#ffffff");
        }
      }
    }
    if (!from && block.card) {
      const top = y + size * PAD.y + (block.name ? size * NAME * 1.5 : 0);
      const middle = top + size * (CARD / 2);
      const icon = size * 2.5;
      const box = middle - icon / 2;
      const strong = message.missing ? "#77728a" : theme.names[0];
      pen.box(inside, box, icon, icon, message.kind === "voice" || message.kind === "audio" ? icon / 2 : size * 0.5, strong);
      if (message.missing) pen.box(inside + icon * 0.28, middle - size * 0.09, icon * 0.44, size * 0.18, 0, "#ffffff");
      else if (message.kind === "voice" || message.kind === "audio")
        pen.shape([[inside + icon * 0.38, middle - icon * 0.2], [inside + icon * 0.72, middle], [inside + icon * 0.38, middle + icon * 0.2]], "#ffffff");
      else {
        const end = message.kind === "contact" ? "@" : (/\.(\w{1,4})$/.exec(message.file ?? "")?.[1] ?? "").toUpperCase();
        const fit = Math.min(size, (icon * 0.8) / Math.max(0.1, type.width(end, BOLD)));
        pen.text(inside + (icon - type.width(end, BOLD) * fit) / 2, middle + fit * 0.36, end, fit, BOLD, "#ffffff");
      }
      const x = inside + icon + size * 0.7;
      const limit = (left + block.width - size * PAD.x - x) / size;
      const detail = message.missing ? "" : scene.detail(message.file ?? "");
      row(clip(type, block.card, limit), x, middle + (detail ? -size * 0.2 : size * 0.35), size, INK);
      if (detail) row(clip(type, detail, limit / 0.85), x, middle + size * 1.1, size * 0.85, QUIET);
    }
    for (let n = from; n < to; n++) {
      const line = block.lines[n];
      const x = line.back ? left + block.width - size * PAD.x - line.width * each : inside;
      row(line, x, base(n), each, message.deleted ? QUIET : INK, 0);
    }
    if (to === block.lines.length) {
      const bottom = y + tall - size * PAD.y;
      if (alone) {
        const wide = type.width(block.time) * size * TIME;
        pen.box(left + block.width - size * PAD.x - wide - size * 0.35, bottom - size * 0.85, wide + size * 0.7, size * 1.1, size * 0.55, theme.edge ? "#ffffff" : "#eeedf3");
      }
      right(block.time, left + block.width - size * PAD.x, bottom - size * 0.05, size * TIME, QUIET);
    }
  }
}

/** The start of a name, on one line. */
function clip(type: Typesetter, words: string, room: number): Line {
  const [line, more] = type.lines(words, room);
  if (!more) return line;
  let cut = [...words];
  while (cut.length > 1) {
    cut = cut.slice(0, Math.ceil(cut.length * 0.9) - 1);
    const short = type.lines(`${cut.join("").trimEnd()}…`, room);
    if (short.length === 1) return short[0];
  }
  return line;
}

export const files = (page: Page, messages: Message[]): Message[] =>
  page.parts.flatMap(({ block, from }) => (from ? [] : block.media.length ? block.media.map(({ at }) => at) : [block.at]))
    .map((at) => messages[at])
    .filter((message) => message?.file && !message.missing);
