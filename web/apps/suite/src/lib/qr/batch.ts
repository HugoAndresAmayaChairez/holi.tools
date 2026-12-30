/** Lists of codes and how they fill a sheet. */
export interface Row {
  name: string;
  text: string;
}

const LIMIT = 1000;

/** Split delimited text, honouring quoted cells that hold commas or line breaks. */
export function cells(source: string, mark: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let at = 0; at < source.length; at++) {
    const char = source[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[at + 1] === '"') cell += source[++at];
      else quoted = false;
    } else if (char === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (char === mark) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[at + 1] === "\n") at++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += char;
  }
  rows.push([...row, cell]);
  return rows.map((items) => items.map((item) => item.trim())).filter((items) => items.some(Boolean));
}

/** One code per line: "name, content", or only the content. */
export function parseRows(source: string): { rows: Row[]; left: number } {
  const text = source.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const mark = first.includes("\t") ? "\t" : first.includes(",") ? "," : first.includes(";") ? ";" : ",";
  const all = cells(text, mark).flatMap((items) => {
    if (items.length === 1) return [{ name: items[0], text: items[0] }];
    // Commas inside the content of an unquoted line belong to the content.
    const content = items.slice(1).join(mark === "," ? ", " : mark).replace(/[,;\t\s]+$/, "");
    return content ? [{ name: items[0] || content, text: content }] : items[0] ? [{ name: items[0], text: items[0] }] : [];
  });
  const head = all[0];
  if (head && all.length > 1 && /^(nombre|name|etiqueta)$/i.test(head.name) && /^(contenido|enlace|url|link|texto|content)$/i.test(head.text)) {
    all.shift();
  }
  return { rows: all.slice(0, LIMIT), left: Math.max(0, all.length - LIMIT) };
}

export const PAPER = { carta: [612, 792], a4: [595.28, 841.89] } as const;
export type PaperName = keyof typeof PAPER;

export interface Grid {
  columns: number;
  rows: number;
  perPage: number;
  cell: { width: number; height: number };
  origin: { x: number; y: number };
}

/** Square-ish cells that fill the page, with room for a name when asked. */
export function grid(paper: PaperName, columns: number, names: boolean): Grid {
  const [width, height] = PAPER[paper];
  const margin = 30;
  const cellWidth = (width - margin * 2) / columns;
  const wanted = cellWidth * (names ? 1.16 : 1);
  const rows = Math.max(1, Math.floor((height - margin * 2) / wanted));
  const y = (height - rows * wanted) / 2;
  return {
    columns,
    rows,
    perPage: columns * rows,
    cell: { width: cellWidth, height: wanted },
    origin: { x: margin, y },
  };
}
