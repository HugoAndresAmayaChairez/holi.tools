import { english } from "./english";
import { latin, spanish } from "./spanish";

export type Spoken = "es-419" | "es-ES" | "en";
/** A stretch of the text that is said in one breath of work, usually a sentence. */
export interface Piece {
  /** Where it is in the text on screen. */
  from: number;
  to: number;
  /** What the voice receives. */
  say: string;
  /** Silence after it, in seconds. */
  rest: number;
}
/** The voices lose the thread in very long sentences and rush very short ones. */
const MOST = 260;
const LEAST = 45;

export function speakable(text: string, lang: Spoken): string {
  text = text.normalize("NFC").replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "").replace(/\s+/g, " ")
    .replace(/^\s*(?:[-–—*•·▪◦●○■□➢✓✔]|#{1,6}(?=\s))\s*/, "").replace(/[*_~`|<>{}[\]^•·▪◦●○■□➢✓✔]+/g, " ").replace(/\.{4,}/g, ". ").replace(/_{2,}/g, " ");
  text = lang === "en" ? english(text) : spanish(text);
  if (lang === "es-419") text = latin(text);
  text = text.replace(/\p{Extended_Pictographic}|[\u{1f1e6}-\u{1f1ff}\ufe0f]/gu, " ")
    .replace(/[“”«»„]/g, '"').replace(/[‘’´`]/g, "'").replace(/\s[–—-]\s|[–—]/g, ", ").replace(/[()]/g, ", ").replace(/["]/g, "")
    .replace(/\s+/g, " ").replace(/\s+([,.;:!?…])/g, "$1").replace(/([,;:])(?:\s*[,;:])+/g, "$1").replace(/,\s*([.!?…])/g, "$1").replace(/^[\s,;:.]+/, "").trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return "";
  return /[.!?…]$/.test(text) ? text : `${text.replace(/[,;:]$/, "")}.`;
}

const SHORTENED = /(?:^|[\s(¿¡"«])(?:Sr|Sra|Srta|Sres|Dr|Dra|Lic|Ing|Mtro|Mtra|Prof|Profa|Arq|Gral|Av|Avda|Blvd|Col|Calz|Edif|Depto|Dpto|n[úu]m|No|Tel|Cel|p[áa]gs?|pp?|vol|fig|cap|[Aa]rts?|fracc|aprox|vs|Cd|Sto|Sta|ej|Mr|Mrs|Ms|St|Ave|Rd|Jr|Inc|Ltd|Co|ext|int|\p{Lu}|[ap]\.\s?m|e\.g|i\.e|al)\.$/iu;

/** Ends of sentences inside a paragraph, as positions in it. */
function* sentences(text: string): Generator<[number, number]> {
  let from = 0;
  for (const mark of text.matchAll(/[.!?…]+["”»')\]]*(?=\s+)/g)) {
    const to = mark.index + mark[0].length;
    const next = text.slice(to).trimStart();
    if (mark[0] === "." && SHORTENED.test(text.slice(from, to))) continue;
    // "3 p. m. en punto", "Artículo 5. fracción": a sentence never starts in lower case.
    if (mark[0][0] === "." && /^\p{Ll}/u.test(next)) continue;
    // "1. Primer punto" is one thing.
    if (/^\s*\(?[\p{L}\d]{1,3}[.)]$/u.test(text.slice(from, to))) continue;
    yield [from, to];
    from = to;
  }
  if (text.slice(from).trim()) yield [from, text.length];
}
/** Cuts what is too long where a person would breathe. */
function* breaths(text: string, from: number, to: number): Generator<[number, number, boolean]> {
  while (to - from > MOST) {
    const part = text.slice(from, from + MOST);
    const marks = [...part.matchAll(/[;:,)—–](?=\s)/g)].map(({ index }) => index + 1).filter((at) => at > MOST * 0.35);
    const at = marks.at(-1) ?? (part.lastIndexOf(" ") > 40 ? part.lastIndexOf(" ") : MOST);
    yield [from, from + at, false];
    from += at;
  }
  yield [from, to, true];
}

export function pieces(text: string, lang: Spoken): Piece[] {
  const all: Piece[] = [];
  const add = (from: number, to: number, rest: number) => {
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    const say = speakable(text.slice(from, to), lang);
    if (say) all.push({ from, to, say, rest });
  };
  for (const { 0: block, index: base } of text.matchAll(/[^\n]+(?:\n(?!\s*\n)[^\n]+)*/g)) {
    // Lines of a paragraph pasted with its breaks go together; a list keeps one item per line.
    const lines = block.split("\n");
    const list = lines.length > 1 && lines.some((line, at) => at > 0 && /^\s*(?:[-–—*•·▪◦●○■□➢✓✔]|\(?[\p{L}\d]{1,3}[.)]\s)/u.test(line));
    const wrapped = !list && lines.length > 1 && lines.slice(0, -1).every((line) => line.trim().length > 45);
    let start = base;
    for (const paragraph of wrapped ? [block] : lines) {
      let held: [number, number] | null = null;
      for (const [from, to] of sentences(paragraph)) {
        const now: [number, number] = held ? [held[0], to] : [from, to];
        if (held && now[1] - now[0] > MOST) {
          for (const [a, b, last] of breaths(paragraph, ...held)) add(start + a, start + b, last ? 0.35 : 0.1);
          held = [from, to];
        } else held = now;
        if (held[1] - held[0] >= LEAST) {
          for (const [a, b, last] of breaths(paragraph, ...held)) add(start + a, start + b, last ? 0.35 : 0.1);
          held = null;
        }
      }
      if (held) add(start + held[0], start + held[1], 0.35);
      if (all.length) all[all.length - 1].rest = 0.7;
      start += paragraph.length + 1;
    }
  }
  return all;
}

const COMMON = { es: /(?<!\p{L})(?:el|la|los|las|de|que|y|en|un|una|por|con|para|es|se|del|al|su)(?!\p{L})/giu, en: /(?<!\p{L})(?:the|of|and|to|in|a|is|that|for|it|with|as|was|on|are|this)(?!\p{L})/giu };
/** English or Spanish, by its most common words. Null when there is too little to tell. */
export function guess(text: string): "es" | "en" | null {
  text = text.slice(0, 5000);
  const es = (text.match(COMMON.es)?.length ?? 0) + (text.match(/[ñ¿¡áéíóú]/gi)?.length ?? 0);
  const en = text.match(COMMON.en)?.length ?? 0;
  return es === en ? null : es > en ? "es" : "en";
}
