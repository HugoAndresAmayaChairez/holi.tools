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

export const BOLD = 1;
export const ITALIC = 2;
export const STRIKE = 4;
export const MONO = 8;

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

/** Width, for a size of 1, of text our font does not have. */
export type Measure = (text: string, style: number) => number;
/** An emoji takes a square a little larger than the letters. */
export const EMOJI = 1.25;

const URL_ = /https?:\/\/[^\s<>"“”]+|www\.[^\s<>"“”]+\.[^\s<>"“”]+/gi;
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Scripts written without spaces: a line may end after any character. */
const LOOSE = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\uff00-\uffef]|[\ud840-\ud888]/;
const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const STYLES: [mark: string, style: number][] = [["```", MONO], ["*", BOLD], ["_", ITALIC], ["~", STRIKE], ["`", MONO]];

interface Piece {
  text: string;
  style: number;
  url?: string;
}
/** WhatsApp's own marks: *bold*, _italic_, ~struck~ and ```code```. */
function styled(text: string, style: number): Piece[] {
  for (const [mark, add] of STYLES) {
    if (style & add) continue;
    const m = mark.replace(/\*/g, "\\*");
    const found = new RegExp(`(?<![\\p{L}\\p{N}])${m}(?=\\S)([^\\n]*?[^\\s])${m}(?![\\p{L}\\p{N}])`, "u").exec(text);
    if (!found || found[1].startsWith(mark)) continue;
    const inside = add === MONO ? [{ text: found[1], style: style | MONO }] : styled(found[1], style | add);
    return [...styled(text.slice(0, found.index), style), ...inside, ...styled(text.slice(found.index + found[0].length), style)];
  }
  return text ? [{ text, style }] : [];
}
function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const found of text.matchAll(URL_)) {
    const link = found[0].replace(/[.,;:!?)\]}'*_~]+$/, "");
    out.push(...styled(text.slice(from, found.index), 0));
    out.push({ text: link, style: 0, url: /^www/i.test(link) ? `https://${link}` : link });
    from = found.index + link.length;
  }
  return [...out, ...styled(text.slice(from), 0)];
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
  constructor(private faces: [regular: Face, bold: Face], private measure: Measure) {}

  face = (style: number): Face => this.faces[style & BOLD ? 1 : 0];
  width(text: string, style = 0): number {
    const face = this.face(style);
    let sum = 0;
    for (const letter of text) sum += face.widths[face.glyphs.get(letter.codePointAt(0)!) ?? 0];
    return sum / 1000;
  }
  private knows(cluster: string): boolean {
    for (const letter of cluster) if (!this.faces[0].glyphs.has(letter.codePointAt(0)!)) return false;
    return true;
  }

  private tokens(text: string): Token[] {
    const out: Token[] = [];
    for (const piece of pieces(text)) {
      const { style, url } = piece;
      const plain = (part: string) => {
        for (const bit of part.split(/( +)/)) {
          if (!bit) continue;
          const last = out.at(-1);
          const space = bit[0] === " ";
          out.push({ kind: "text", text: bit, width: this.width(bit, style), style, url, space, open: !last || last.space || last.kind === "emoji" });
        }
      };
      if (this.knows(piece.text)) {
        plain(piece.text);
        continue;
      }
      let known = "";
      const flush = () => {
        if (known) plain(known);
        known = "";
      };
      for (const { segment } of segmenter.segment(piece.text.replace(/\t/g, "    ").replace(/[\u00a0\u2000-\u200a\u202f]/g, " ").replace(/[\u0000-\u001f\u200b\u2060\ufffc]/g, "").normalize("NFC"))) {
        if (this.knows(segment)) {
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

  /** Break text into lines no wider than `room`, for a size of 1. */
  lines(text: string, room: number): Line[] {
    return text.split("\n").flatMap((part) => (RTL.test(part) ? this.back(part, room) : this.forward(part, room)));
  }

  private back(text: string, room: number): Line[] {
    const lines: Line[] = [];
    const first = /\p{L}/u.exec(text)?.[0] ?? "";
    const put = (words: string) => {
      const width = Math.min(room, this.measure(words, 0));
      lines.push({ runs: [{ kind: "drawn", text: words, x: 0, width, style: 0 }], width, back: RTL.test(first) });
    };
    let line = "";
    for (const word of text.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && this.measure(next, 0) > room) {
        put(line);
        line = word;
      } else line = next;
    }
    put(line);
    return lines;
  }

  private forward(text: string, room: number): Line[] {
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
    const tokens = this.tokens(text);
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
