import type { Word } from "../pdf/bank";

interface Line {
  words: Word[];
  x0: number;
  x1: number;
  y: number;
  size: number;
}
const textOf = (line: Line) => line.words.map(({ text }) => text).join(" ");
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** Lines in the order the file writes them, which is how columns stay apart. */
function linesOf(words: Word[]): Line[] {
  const lines: Line[] = [];
  for (const word of words) {
    const line = lines.at(-1);
    const small = line && word.size < line.size * 0.78;
    if (line && Math.abs(word.y - line.y) < line.size * 0.5 && word.x0 > line.x1 - line.size) {
      // A small number glued to a word is a call to a footnote.
      if (small && /^[\d,*†‡]+$/.test(word.text)) continue;
      line.words.push(word);
      line.x1 = Math.max(line.x1, word.x1);
      if (word.size > line.size) Object.assign(line, { size: word.size, y: word.y });
    } else lines.push({ words: [word], x0: word.x0, x1: word.x1, y: word.y, size: word.size });
  }
  return lines;
}
/** The words of a PDF as text to read: paragraphs whole, words joined, no page numbers nor repeated headings. */
export function flow(pages: Word[][]): string {
  const sheets = pages.map(linesOf);
  const plain = (line: Line) => textOf(line).toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const edges = (lines: Line[]) => {
    const down = [...lines].sort((a, b) => a.y - b.y);
    return new Set([...down.slice(0, 2), ...down.slice(-2)]);
  };
  const normal = middle(sheets.flat().map(({ size }) => size));
  // “Chapter 1” and “Chapter 2” in large letters are titles, not the same heading with another page number.
  const mark = (line: Line) => (line.size > normal * 1.15 ? textOf(line) : plain(line));
  const seen = new Map<string, number[]>();
  for (const lines of sheets) for (const line of edges(lines)) seen.set(mark(line), [...(seen.get(mark(line)) ?? []), line.y]);
  const often = Math.max(3, pages.length * 0.3);
  /** The same words at the same height of many pages. */
  const repeated = (line: Line) => seen.get(mark(line))!.filter((y) => Math.abs(y - line.y) < line.size / 2).length >= often;
  const pageNumber = /^(?:p[áa]g(?:ina|\.)?|page)?\s*[-–—]?\s*(?:#|[ivxl]+)\s*[-–—]?(?:\s*(?:de|of|\/)\s*#)?$/;

  let text = "";
  let last: Line | null = null;
  for (const lines of sheets) {
    const edge = edges(lines);
    const body = lines.filter((line) => !edge.has(line) || !(pageNumber.test(plain(line)) || repeated(line)));
    const gaps = body.slice(1).map((line, at) => line.y - body[at].y).filter((gap, at) => gap > 0 && gap < body[at].size * 3);
    const step = middle(gaps) || 14;
    const right = Math.max(...body.map(({ x1 }) => x1), 0);
    for (const [at, line] of body.entries()) {
      const said = textOf(line);
      if (last) {
        const before = text.at(-1)!;
        const gap = line.y - last.y;
        const ended = /[.!?:…"”»)]/.test(before);
        const short = last.x1 < (at ? right : last.x1 + 1) - last.size * 5;
        const sized = Math.abs(line.size - last.size) > last.size * 0.15;
        const item = /^[-–—•·▪◦●○■□➢✓]/u.test(said) || ((ended || short) && /^\(?(?:\p{L}|[ivxl]+|\d{1,3})[.)]\s/u.test(said));
        const apart = at ? gap > step * 1.45 || (ended && line.x0 > last.x0 + last.size * 0.9 && gap > 0) || (short && (ended || gap <= 0 || /^\p{Lu}/u.test(said))) : ended;
        if (sized || item || apart) text += "\n\n";
        else if (/\p{Ll}[-\u00ad]$/u.test(text) && /^\p{Ll}/u.test(said)) text = text.slice(0, -1);
        else text += " ";
      }
      text += said;
      last = line;
    }
  }
  return text.replace(/\u00ad/g, "").trim();
}
