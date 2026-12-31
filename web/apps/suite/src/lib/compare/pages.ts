import type { Word } from "../pdf/bank";
import { labelEnd, plainMargin, unlabel, type Block } from "./blocks";

/** A PDF only knows where each word is. This puts the paragraphs back together. */
interface Line {
  words: Word[];
  text: string;
  x0: number;
  x1: number;
  y: number;
  size: number;
  /** Wide gaps: the row of a table. */
  row: boolean;
  cells: { x0: number; text: string }[];
  /** Where its text starts, after the number if it has one. */
  body: number;
  /** Edges of the column it belongs to. */
  left: number;
  right: number;
}

const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

function linesOf(words: Word[]): Line[] {
  const rows: Word[][] = [];
  for (const word of [...words].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && word.y - row[0].y < Math.max(word.size, row[0].size) * 0.45) row.push(word);
    else rows.push([word]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x0 - b.x0);
    const size = middle(row.map((word) => word.size));
    const cells: Line["cells"] = [];
    // The space after a number or a bullet is not a column.
    const numbered = row.length > 1 && row[1].x0 - row[0].x1 < size * 6 && labelEnd(`${row[0].text} X`) > row[0].text.length;
    row.forEach((word, at) => {
      const gap = at ? word.x0 - row[at - 1].x1 : 0;
      // Justified text also has wide spaces, but never this wide.
      const wide = gap > size * 2.2 && !(numbered && at === 1);
      if (!at || wide) cells.push({ x0: word.x0, text: word.text });
      else cells.at(-1)!.text += (gap < size * 0.05 && !/^\p{L}/u.test(word.text) ? "" : " ") + word.text;
    });
    return { words: row, text: cells.map((cell) => cell.text).join("\t"), cells, x0: row[0].x0, x1: Math.max(...row.map((word) => word.x1)), y: row[0].y, size, row: cells.length > 1, body: row[numbered ? 1 : 0].x0, left: 0, right: 0 };
  });
}

/** Two columns of running text, as in bilingual contracts, are read one after the other. */
function columns(words: Word[]): Word[][] {
  if (words.length < 60) return [words];
  const [low, high] = [Math.min(...words.map((word) => word.x0)), Math.max(...words.map((word) => word.x1))];
  const lines = linesOf(words);
  let best = { cut: 0, lines: 0 };
  for (let cut = low + (high - low) * 0.35; cut < low + (high - low) * 0.65; cut += 3) {
    let clear = 0;
    for (const line of lines) {
      const before = line.words.filter((word) => word.x1 <= cut);
      const after = line.words.filter((word) => word.x0 >= cut);
      if (!before.length || !after.length || before.length + after.length < line.words.length) continue;
      const gap = Math.min(...after.map((word) => word.x0)) - Math.max(...before.map((word) => word.x1));
      // Both sides are full of text; a table would have holes.
      if (gap > line.size * 0.9 && before.length > 2 && after.length > 2) clear++;
    }
    if (clear > best.lines) best = { cut, lines: clear };
  }
  if (best.lines < Math.max(6, lines.length * 0.5)) return [words];
  // A title across both columns splits the page in bands.
  const out: Word[][] = [];
  let sides: [Word[], Word[]] = [[], []];
  const close = () => {
    out.push(...sides.filter((side) => side.length));
    sides = [[], []];
  };
  for (const line of lines) {
    if (line.words.some((word) => word.x0 < best.cut && word.x1 > best.cut)) {
      close();
      out.push(line.words);
    } else for (const word of line.words) sides[word.x0 < best.cut ? 0 : 1].push(word);
  }
  close();
  return out;
}

export function fromPages(pages: Word[][], heights: number[] = []): Block[] {
  const found = pages.map((words) =>
    columns(words).flatMap((part) => {
      const lines = linesOf(part);
      const plain = lines.filter((line) => !line.row);
      const left = Math.min(...(plain.length ? plain : lines).map((line) => line.x0));
      const right = Math.max(...(plain.length ? plain : lines).map((line) => line.x1));
      return lines.map((line) => ({ ...line, left, right }));
    }),
  );

  // What repeats at the top or the bottom of the pages is not part of the text.
  const shape = (line: Line) => `${line.text.replace(/\d+/g, "#").replace(/\s+/g, " ").toLowerCase()} ${Math.round(line.y / 6)}`;
  const seen = new Map<string, number>();
  const ends = found.map((lines) => {
    const byPlace = [...lines].sort((a, b) => a.y - b.y);
    return new Set([...byPlace.slice(0, 3), ...byPlace.slice(-3)]);
  });
  ends.forEach((lines) => new Set([...lines].map(shape)).forEach((key) => seen.set(key, (seen.get(key) ?? 0) + 1)));
  const need = Math.max(2, Math.ceil(pages.length * 0.4));
  const margins = new Map<string, string>();
  const body = found.map((lines, page) =>
    lines.filter((line) => {
      if (!ends[page].has(line)) return true;
      const alone = !plainMargin(line.text) && /\d/.test(line.text) && (!heights[page] || line.y < heights[page] * 0.12 || line.y > heights[page] * 0.88);
      if ((seen.get(shape(line)) ?? 0) < need) return !alone;
      const text = plainMargin(line.text.replace(/\s+/g, " "));
      if (text) margins.set(shape(line), text);
      return false;
    }),
  );

  const all = body.flat();
  const steps: number[] = [];
  for (const lines of body) for (let at = 1; at < lines.length; at++) if (lines[at].y > lines[at - 1].y) steps.push((lines[at].y - lines[at - 1].y) / lines[at].size);
  const step = middle(steps.filter((one) => one < 3)) || 1.2;
  const usual = middle(all.map((line) => line.size));

  const blocks: Block[] = [];
  let open: { text: string; page: number; size: number; row: boolean } | null = null;
  const close = () => {
    if (!open) return;
    const text = open.text.replace(/[ \u00a0]+/g, " ");
    if (text.trim()) blocks.push({ ...unlabel(text), page: open.page + 1, ...(open.size > usual * 1.15 && text.length < 160 && { title: true }) });
    open = null;
  };
  let last: Line | null = null;
  let table: { cells: Line["cells"]; y: number; page: number } | null = null;
  body.forEach((lines, page) => {
    for (const line of lines) {
      // The second line of a cell: fewer cells, each one right under another.
      if (table && open && table.page === page && line.cells.length < table.cells.length && line.y > table.y && line.y - table.y < line.size * Math.max(1.45, step * 1.1)) {
        const above = line.cells.map((cell) => table!.cells.find((one) => Math.abs(one.x0 - cell.x0) < line.size * 0.4));
        if (above.every(Boolean)) {
          line.cells.forEach((cell, at) => (above[at]!.text += ` ${cell.text}`));
          open.text = table.cells.map((cell) => cell.text).join("\t");
          table.y = line.y;
          continue;
        }
      }
      table = line.row ? { cells: line.cells.map((cell) => ({ ...cell })), y: line.y, page } : null;
      const follows = (() => {
        if (!open || !last || last.row || line.row) return false;
        // Its first word would have fitted on the line above: the break was on purpose.
        const first = line.words[0].x1 - line.words[0].x0;
        if (last.x1 + first + last.size * 0.3 < last.right - last.size * 0.6) return false;
        if (Math.abs(line.size - last.size) > last.size * 0.12) return false;
        if (/\p{L}/u.test(line.text.slice(0, labelEnd(line.text))) || /^\s*[\d(•·▪●○]/.test(line.text)) {
          // "…según la cláusula" / "5. de este contrato" is rare; a new number is not.
          if (labelEnd(line.text) > 0 && /[.:;,)]$|\p{Lu}$/u.test(last.text)) return false;
        }
        const jump = line.y - last.y;
        if (jump > 0 && jump / line.size > Math.max(step * 1.35, step + 0.35)) return false;
        // Another column or page: it goes on unless the sentence was over.
        if (jump <= 0) return !/[.:;]$/.test(last.text);
        // First line set in, as in books.
        return line.x0 - line.left < line.size * 0.9 || [last.x0, last.body].some((x) => Math.abs(line.x0 - x) < line.size * 0.6);
      })();
      if (!follows) {
        close();
        open = { text: line.text, page, size: line.size, row: line.row };
      } else if (/\p{L}-$/u.test(open!.text) && /^\p{Ll}/u.test(line.text)) open!.text = open!.text.slice(0, -1) + line.text;
      else open!.text += ` ${line.text}`;
      last = line;
    }
  });
  close();
  for (const text of new Set(margins.values())) blocks.push({ label: "", text, margin: true });
  return blocks;
}
