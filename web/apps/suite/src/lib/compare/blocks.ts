/** A document as the comparison sees it: its text, paragraph by paragraph. */
export interface Block {
  text: string;
  /** Its number or bullet, apart from the text: adding one clause renumbers all the rest. */
  label: string;
  /** In Word: the program writes the number (true) or someone typed it (false). */
  auto?: boolean;
  /** Page it starts on, when the file has pages. */
  page?: number;
  /** A title inside the document. */
  title?: boolean;
  /** Text repeated on every page. */
  margin?: boolean;
}
export type Notice =
  /** It had tracked changes, read as accepted. */
  | "tracked"
  | "comments"
  /** Some pages were pictures, read with OCR. */
  | "scanned"
  /** Some pages had no text that could be read. */
  | "blank";
export interface Paper {
  name: string;
  kind: "word" | "pdf" | "text" | "photo";
  blocks: Block[];
  words: number;
  pages?: number;
  notices: Notice[];
}

const ORDINAL = "(?:primer[ao]?|segund[ao]|tercer[ao]?|cuart[ao]|quint[ao]|sext[ao]|s[ée]ptim[ao]|octav[ao]|noven[ao]|d[ée]cim[ao]|und[ée]cim[ao]|duod[ée]cim[ao]|vig[ée]sim[ao]|trig[ée]sim[ao])";
const LABEL = new RegExp(
  "^\\s*(" +
    [
      // 1.  1)  1.2.  (a)  a)  iv.
      "\\d{1,3}(?:\\.\\d{1,3})*[.)][-–—]?", "\\((?:\\d{1,3}|[a-zñ]{1,2}|[ivxl]{1,6})\\)", "(?:[a-zñ]|[ivxl]{1,6})\\)", "[ivxl]{1,6}\\.[-–—]?", "[a-zñ]\\.[-–—]?",
      // 1.2 Something, but not 5.5 millones.
      "\\d{1,2}(?:\\.\\d{1,2})+(?=\\s+\\p{Lu})",
      // PRIMERA.-  CLÁUSULA SEGUNDA:
      `(?:cl[áa]usula\\s+)?${ORDINAL}(?:\\s+${ORDINAL})?\\s*[.:][-–—]?`, `cl[áa]usula\\s+${ORDINAL}(?:\\s+${ORDINAL})?`,
      `(?:clause|section|article|art[íi]culo|secci[óo]n|cl[áa]usula)\\s+\\d{1,3}(?:\\.\\d{1,3})*[.:]?[-–—]?`,
      "[•·▪◦‣●○■□➢✓*\\uf0b7\\uf0a7–—-]",
    ].join("|") +
    ")\\s+(?=\\S)",
  "iu",
);
/** Letters at the start that are only the number of the paragraph, and the spaces around it. */
export function labelEnd(text: string): number {
  const start = text.length - text.trimStart().length;
  const found = LABEL.exec(text);
  // Upper and lower case count here: "5.5 millones" is an amount.
  if (!found || (/^\d+(\.\d+)+$/.test(found[1]) && !/^\p{Lu}/u.test(text.slice(found[0].length)))) return start;
  return found[0].length;
}
/** Take the number off the start of a paragraph. */
export function unlabel(text: string): { label: string; text: string } {
  const end = labelEnd(text);
  const label = text.slice(0, end).trim();
  return { label: /^[^\p{L}\p{N}(]$/u.test(label) ? "•" : label, text: text.slice(end).trim() };
}

/** Headers and footers without the page number, which is different on every page. Empty if there was nothing else. */
export function plainMargin(text: string): string {
  const rest = text
    .replace(/(?:p[áa]g(?:ina|s?\.)?|page|hoja)\s*#?\d+(?:\s*(?:de|of|\/)\s*\d+)?/giu, "")
    .replace(/^[\s\-–—|]*\d+(?:\s*(?:de|of|\/)\s*\d+)?[\s\-–—|]*$/iu, "")
    .replace(/^[\s\-–—|·]+|[\s\-–—|·]+$/gu, "");
  return /[\p{L}\p{N}]/u.test(rest) ? rest : "";
}

export const countWords = (blocks: Block[]): number =>
  blocks.reduce((sum, { text }) => sum + (text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0), 0);

/** Plain text: one paragraph per line, unless its lines were cut to a fixed width. */
export function fromText(source: string): Block[] {
  const text = source.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").replace(/\f/g, "\n\n");
  const lines = text.split("\n");
  const filled = lines.filter((line) => line.trim());
  const longest = Math.max(0, ...filled.map((line) => line.trimEnd().length));
  // Mail and old programs break every line near the same column.
  const near = filled.filter((line) => line.trimEnd().length > longest * 0.8).length;
  const wrapped = longest >= 50 && longest <= 100 && filled.length > 6 && near / filled.length > 0.5;
  const parts: string[] = [];
  let open = false;
  lines.forEach((line, at) => {
    const now = line.trim();
    if (!now) {
      open = false;
      return;
    }
    if (open && !unlabel(now).label) parts[parts.length - 1] += ` ${now}`;
    else parts.push(now);
    // The next word would have fitted here, so the break was on purpose.
    const word = lines[at + 1]?.trim().split(/\s/)[0] ?? "";
    open = wrapped && line.trimEnd().length + word.length + 1 > longest * 0.93;
  });
  return parts.map((part) => unlabel(part));
}

/**
 * With one page nothing repeats, so a PDF cannot tell its header from its text.
 * The other version can: what is a header there is a header here.
 */
export function settleMargins(blocks: Block[], other: Block[]): Block[] {
  const flat = (text: string) => plainMargin(text).toLowerCase().replace(/\s+/g, " ");
  const known = new Set(other.filter((block) => block.margin).map((block) => flat(block.text)));
  const mine = new Set(blocks.filter((block) => block.margin).map((block) => flat(block.text)));
  const moved = blocks.filter((block) => !block.margin && known.has(flat(block.label ? `${block.label} ${block.text}` : block.text)) && !mine.has(flat(block.text)));
  if (!moved.length) return blocks;
  const once = new Map(moved.map((block) => [flat(block.text), { label: "", text: plainMargin(block.text), margin: true, page: undefined }]));
  return [...blocks.filter((block) => !moved.includes(block)), ...once.values()];
}
