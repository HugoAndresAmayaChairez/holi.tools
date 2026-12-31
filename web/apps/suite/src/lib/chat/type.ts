/** Fonts and line breaking, shared by the preview and the PDF. */

export interface Face {
  bytes: Uint8Array;
  unit: number;
  ascent: number;
  descent: number;
  box: number[];
  glyphs: Map<number, number>;
  /** Advance of each glyph, in thousandths of the size. */
  widths: number[];
}

/** The little a TrueType font has to tell us: which characters it draws and how wide they are. */
export function readFace(bytes: Uint8Array): Face {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  for (let n = 0; n < view.getUint16(4); n++) {
    const p = 12 + n * 16;
    tables.set(String.fromCharCode(...bytes.subarray(p, p + 4)), view.getUint32(p + 8));
  }
  const table = (name: string) => tables.get(name)!;
  const unit = view.getUint16(table("head") + 18);
  const mille = (value: number) => (value * 1000) / unit;
  const long = view.getUint16(table("hhea") + 34);
  const total = view.getUint16(table("maxp") + 4);
  const widths = Array.from({ length: total }, (_, glyph) => mille(view.getUint16(table("hmtx") + Math.min(glyph, long - 1) * 4)));
  const glyphs = new Map<number, number>();
  const cmap = table("cmap");
  const sub = cmap + view.getUint32(cmap + 8);
  if (view.getUint16(sub) !== 4) throw new Error("Unexpected font");
  const segments = view.getUint16(sub + 6) / 2;
  for (let n = 0; n < segments; n++) {
    const end = view.getUint16(sub + 14 + n * 2);
    const start = view.getUint16(sub + 16 + (segments + n) * 2);
    const delta = view.getUint16(sub + 16 + (segments * 2 + n) * 2);
    const place = sub + 16 + (segments * 3 + n) * 2;
    const range = view.getUint16(place);
    for (let code = start; code <= end && code < 0xffff; code++) {
      const glyph = range ? view.getUint16(place + range + (code - start) * 2) : code;
      if (range && !glyph) continue;
      glyphs.set(code, (glyph + delta) & 0xffff);
    }
  }
  return {
    bytes,
    unit,
    ascent: mille(view.getInt16(table("hhea") + 4)),
    descent: mille(view.getInt16(table("hhea") + 6)),
    box: [36, 38, 40, 42].map((p) => mille(view.getInt16(table("head") + p))),
    glyphs,
    widths,
  };
}

/**
 * The same font with only the letters in use, for documents of a page or two.
 * Glyphs keep their number, so the text that was already written still fits.
 */
export function trimFace({ bytes }: Face, used: Iterable<number>): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, Uint8Array>();
  for (let n = 0; n < view.getUint16(4); n++) {
    const p = 12 + n * 16;
    const start = view.getUint32(p + 8);
    tables.set(String.fromCharCode(...bytes.subarray(p, p + 4)), bytes.subarray(start, start + view.getUint32(p + 12)));
  }
  const look = (name: string) => {
    const table = tables.get(name)!;
    return new DataView(table.buffer, table.byteOffset, table.byteLength);
  };
  const long = look("head").getInt16(50) === 1;
  const total = look("maxp").getUint16(4);
  const loca = look("loca");
  const glyf = tables.get("glyf")!;
  const place = (glyph: number) => (long ? loca.getUint32(glyph * 4) : loca.getUint16(glyph * 2) * 2);
  const keep = new Set([0]);
  const visit = (glyph: number): void => {
    if (glyph >= total || (keep.has(glyph) && glyph)) return;
    keep.add(glyph);
    const [start, end] = [place(glyph), place(glyph + 1)];
    if (end <= start) return;
    const data = new DataView(glyf.buffer, glyf.byteOffset + start, end - start);
    if (data.getInt16(0) >= 0) return;
    // An accented letter is made of others.
    for (let p = 10, flags = 32; flags & 32; ) {
      flags = data.getUint16(p);
      visit(data.getUint16(p + 2));
      p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0);
    }
  };
  for (const glyph of used) visit(glyph);

  const parts: Uint8Array[] = [];
  const index = new DataView(new ArrayBuffer((total + 1) * 4));
  let size = 0;
  for (let glyph = 0; glyph < total; glyph++) {
    index.setUint32(glyph * 4, size);
    if (!keep.has(glyph)) continue;
    const part = glyf.subarray(place(glyph), place(glyph + 1));
    parts.push(part);
    size += part.length + (-part.length & 3);
  }
  index.setUint32(total * 4, size);
  const shapes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    shapes.set(part, at);
    at += part.length + (-part.length & 3);
  }
  const head = tables.get("head")!.slice();
  new DataView(head.buffer).setInt16(50, 1);
  // What a PDF needs to draw letters it already picked; the rest is for typing.
  const out: [string, Uint8Array][] = [];
  for (const name of ["cvt ", "fpgm", "glyf", "head", "hhea", "hmtx", "loca", "maxp", "prep"]) {
    const table = name === "glyf" ? shapes : name === "loca" ? new Uint8Array(index.buffer) : name === "head" ? head : tables.get(name);
    if (table) out.push([name, table]);
  }
  const start = 12 + out.length * 16;
  const file = new Uint8Array(out.reduce((all, [, table]) => all + table.length + (-table.length & 3), start));
  const top = new DataView(file.buffer);
  const power = Math.floor(Math.log2(out.length));
  top.setUint32(0, 0x00010000);
  [out.length, 16 << power, power, (out.length - (1 << power)) * 16].forEach((value, n) => top.setUint16(4 + n * 2, value));
  let next = start;
  out.forEach(([name, table], n) => {
    const p = 12 + n * 16;
    [...name].forEach((letter, k) => (file[p + k] = letter.charCodeAt(0)));
    file.set(table, next);
    const wide = table.length + (-table.length & 3);
    let check = 0;
    for (let q = next; q < next + wide; q += 4) check = (check + top.getUint32(q)) >>> 0;
    top.setUint32(p + 4, check);
    top.setUint32(p + 8, next);
    top.setUint32(p + 12, table.length);
    next += wide;
  });
  return file;
}

export const BOLD = 1;
export const ITALIC = 2;
export const STRIKE = 4;
export const MONO = 8;
/** The letters of the brand, when whoever made the typesetter gave a third face. */
export const DISPLAY = 16;

export interface Run {
  /** Letters our font has, an emoji, or text the browser has to draw. */
  kind: "text" | "emoji" | "drawn";
  text: string;
  x: number;
  width: number;
  style: number;
  url?: string;
}
export interface Line {
  runs: Run[];
  width: number;
  /** Written from right to left. */
  back?: boolean;
}

export type Faces = [regular: Face, bold: Face, display?: Face];
export const faceOf = (faces: Faces, style: number): 0 | 1 | 2 => (style & DISPLAY && faces[2] ? 2 : style & BOLD ? 1 : 0);

/** Width, for a size of 1, of text our font does not have. */
export type Measure = (text: string, style: number) => number;
/** An emoji takes a square a little larger than the letters. */
export const EMOJI = 1.25;

const URL_ = /https?:\/\/[^\s<>"“”]+|www\.[^\s<>"“”]+\.[^\s<>"“”]+/gi;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Scripts written without spaces: a line may end after any character. */
const LOOSE = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\uff00-\uffef]|[\ud840-\ud888]/;
const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
interface Piece {
  text: string;
  style: number;
  url?: string;
}
const MARKS: Record<string, number> = { "*": BOLD, _: ITALIC, "~": STRIKE, "`": MONO, "```": MONO };
const WORD = /[\p{L}\p{N}]/u;
/**
 * WhatsApp's own marks: *bold*, _italic_, ~struck~ and ```code```. It reads the
 * text once and keeps its own list of open marks, so no message is too long for it.
 */
function styled(text: string): Piece[] {
  if (!/[*_~`]/.test(text)) return text ? [{ text, style: 0 }] : [];
  const signs = [...text.matchAll(/```|[*_~`]/g)].map((found) => {
    const [mark] = found;
    const [before, after] = [text[found.index - 1] ?? "", text[found.index + mark.length] ?? ""];
    return { mark, at: found.index, opens: !WORD.test(before) && /\S/.test(after), closes: /\S/.test(before) && !WORD.test(after) };
  });
  // Inside code nothing else counts, so each code mark needs to know where the next one closes.
  const closer: number[] = [];
  const next: Record<string, number> = {};
  for (let n = signs.length - 1; n >= 0; n--) {
    closer[n] = next[signs[n].mark] ?? -1;
    if (signs[n].closes) next[signs[n].mark] = n;
  }
  const spans: { mark: string; from: number; to: number }[] = [];
  let open: { mark: string; at: number }[] = [];
  for (let n = 0; n < signs.length; n++) {
    const { mark, at, opens, closes } = signs[n];
    if (MARKS[mark] === MONO) {
      if (!opens || closer[n] < 0) continue;
      spans.push({ mark, from: at, to: signs[closer[n]].at });
      n = closer[n];
      continue;
    }
    const start = open.findIndex((one) => one.mark === mark);
    if (start >= 0 && closes && at > open[start].at + 1) {
      spans.push({ mark, from: open[start].at, to: at });
      // What opened inside and did not close is only a sign.
      open = open.slice(0, start);
    } else if (start < 0 && opens) open.push({ mark, at });
  }
  const edges = spans
    .flatMap(({ mark, from, to }) => [{ at: from, mark, on: true }, { at: to, mark, on: false }])
    .sort((a, b) => a.at - b.at);
  const out: Piece[] = [];
  let style = 0;
  let from = 0;
  for (const { at, mark, on } of edges) {
    if (at > from) out.push({ text: text.slice(from, at), style });
    style = on ? style | MARKS[mark] : style & ~MARKS[mark];
    from = at + mark.length;
  }
  if (from < text.length) out.push({ text: text.slice(from), style });
  return out;
}
function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const found of text.matchAll(URL_)) {
    const link = found[0].replace(/[.,;:!?)\]}'*_~]+$/, "");
    out.push(...styled(text.slice(from, found.index)));
    out.push({ text: link, style: 0, url: /^www/i.test(link) ? `https://${link}` : link });
    from = found.index + link.length;
  }
  return out.concat(styled(text.slice(from)));
}

interface Token {
  kind: Run["kind"];
  text: string;
  width: number;
  style: number;
  url?: string;
  space?: boolean;
  /** A line may start here. */
  open?: boolean;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export class Typesetter {
  constructor(private faces: Faces, private measure: Measure) {}

  face = (style: number): Face => this.faces[faceOf(this.faces, style)]!;
  width(text: string, style = 0): number {
    const face = this.face(style);
    let sum = 0;
    for (const letter of text) sum += face.widths[face.glyphs.get(letter.codePointAt(0)!) ?? 0];
    return sum / 1000;
  }
  /** Width of a name or label with everything it may have, emojis too. */
  full = (text: string, style = 0): number => Math.max(0, ...this.lines(text, Infinity, style).map((line) => line.width));
  private knows(cluster: string, style: number): boolean {
    const { glyphs } = this.face(style & DISPLAY);
    for (const letter of cluster) if (!glyphs.has(letter.codePointAt(0)!)) return false;
    return true;
  }

  private tokens(text: string, base?: number): Token[] {
    const out: Token[] = [];
    for (const piece of base === undefined ? pieces(text) : [{ text, style: base } as Piece]) {
      const { style, url } = piece;
      const plain = (part: string) => {
        for (const bit of part.split(/( +)/)) {
          if (!bit) continue;
          const last = out.at(-1);
          const space = bit[0] === " ";
          out.push({ kind: "text", text: bit, width: this.width(bit, style), style, url, space, open: !last || last.space || last.kind === "emoji" });
        }
      };
      if (this.knows(piece.text, style)) {
        plain(piece.text);
        continue;
      }
      let known = "";
      const flush = () => {
        if (known) plain(known);
        known = "";
      };
      for (const { segment } of segmenter.segment(piece.text.replace(/\t/g, "    ").replace(/[\u00a0\u2000-\u200a\u202f]/g, " ").replace(/[\u0000-\u001f\u200b\u2060\ufffc]/g, "").normalize("NFC"))) {
        if (this.knows(segment, style)) {
          known += segment;
          continue;
        }
        flush();
        const last = out.at(-1);
        if (PICTURE.test(segment)) {
          // Hearts and other old symbols travel without the mark that gives them colour.
          const text = [...segment].length === 1 && !/\p{Emoji_Presentation}/u.test(segment) ? `${segment}\ufe0f` : segment;
          out.push({ kind: "emoji", text, width: EMOJI, style: 0, url, open: true });
          continue;
        }
        const loose = LOOSE.test(segment);
        const width = this.measure(segment, style);
        if (last?.kind === "drawn" && last.style === style && last.url === url && !loose && !LOOSE.test(last.text)) {
          last.text += segment;
          last.width = this.measure(last.text, style);
        } else out.push({ kind: "drawn", text: segment, width, style, url, open: !last || last.space || last.kind === "emoji" || loose || LOOSE.test(last.text) });
      }
      flush();
    }
    return out;
  }

  /**
   * Break text into lines no wider than `room`, for a size of 1. With `base` it is
   * one of our labels or a name: all in that style, and its signs are only signs.
   */
  lines(text: string, room: number, base?: number): Line[] {
    return text.split("\n").flatMap((part) => (RTL.test(part) ? this.back(part, room, base) : this.forward(part, room, base)));
  }

  private back(text: string, room: number, style = 0): Line[] {
    const lines: Line[] = [];
    const first = /\p{L}/u.exec(text)?.[0] ?? "";
    const put = (words: string) => {
      const width = Math.min(room, this.measure(words, style));
      lines.push({ runs: [{ kind: "drawn", text: words, x: 0, width, style }], width, back: RTL.test(first) });
    };
    let line = "";
    for (const word of text.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && this.measure(next, style) > room) {
        put(line);
        line = word;
      } else line = next;
    }
    put(line);
    return lines;
  }

  private forward(text: string, room: number, base?: number): Line[] {
    const lines: Line[] = [];
    let line: Token[] = [];
    let used = 0;
    const end = () => {
      while (line.at(-1)?.space) line.pop();
      const runs: Run[] = [];
      let x = 0;
      for (const { kind, text, width, style, url } of line) {
        const last = runs.at(-1);
        if (last && kind !== "emoji" && last.kind === kind && last.style === style && last.url === url) {
          last.text += text;
          last.width += width;
        } else runs.push({ kind, text, x, width, style, url });
        x += width;
      }
      lines.push({ runs, width: x });
      line = [];
      used = 0;
    };
    const tokens = this.tokens(text, base);
    for (let from = 0; from < tokens.length; ) {
      let to = from + 1;
      let width = tokens[from].width;
      // Pieces with no gap between them, such as a bold word and its comma, stay together.
      while (!tokens[from].space && to < tokens.length && !tokens[to].open && !tokens[to].space) width += tokens[to++].width;
      const unit = tokens.slice(from, to);
      from = to;
      if (used + width <= room || (unit[0].space && line.length)) {
        line.push(...unit);
        used += width;
        continue;
      }
      if (line.length) end();
      if (width <= room) {
        line = unit;
        used = width;
        continue;
      }
      // Longer than a whole line, such as an address: it breaks anywhere.
      for (const token of unit) {
        let part = "";
        let size = 0;
        const put = () => {
          if (part) line.push({ ...token, text: part, width: size });
          part = "";
          size = 0;
        };
        const letters = token.kind === "emoji" ? [token.text] : token.kind === "text" ? [...token.text] : [...segmenter.segment(token.text)].map(({ segment }) => segment);
        for (const letter of letters) {
          const wide = token.kind === "emoji" ? EMOJI : token.kind === "text" ? this.width(letter, token.style) : this.measure(letter, token.style);
          if (used + wide > room) {
            put();
            end();
          }
          part += letter;
          size += wide;
          used += wide;
        }
        put();
      }
    }
    end();
    return lines;
  }
}

/** One to three emojis alone are shown large, as in the chat. */
export function isLarge(text: string): boolean {
  if (!text || text.length > 45 || /[\p{L}\p{N}](?!\ufe0f?\u20e3)/u.test(text)) return false;
  const all = [...segmenter.segment(text.replace(/\s/g, ""))];
  return all.length > 0 && all.length <= 3 && all.every(({ segment }) => PICTURE.test(segment));
}
