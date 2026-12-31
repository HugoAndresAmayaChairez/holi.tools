import { fold, isBlank, isDate, isStyled, show, type Cell, type Sheet } from "./cell";
import { readMarkup } from "./markup";
import { readXls } from "./xls";
import { readZip } from "./xlsx";

/** Text in whatever alphabet it was saved. Excel in Spanish still writes CSV in Windows-1252. */
export function readText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** One text with cells split by commas, semicolons, tabs or bars. */
export function readCsv(source: string): Cell[][] {
  let text = source.replace(/^\ufeff/, "");
  // Excel's own way of saying which mark splits the cells.
  const said = /^sep=(.)\r?\n/i.exec(text);
  if (said) text = text.slice(said[0].length);
  const mark = said?.[1] ?? guessMark(text);
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let at = 0;
  while (at <= text.length) {
    let value: string;
    if (text[at] === '"') {
      const start = ++at;
      let double = false;
      for (;;) {
        const end = text.indexOf('"', at);
        if (end < 0) {
          at = text.length + 1;
          break;
        }
        at = end + 1;
        if (text[at] !== '"') break;
        double = true;
        at++;
      }
      value = text.slice(start, at - 1);
      if (double) value = value.replace(/""/g, '"');
      // Whatever follows the closing quote still belongs to the cell.
      const rest = at;
      while (at < text.length && text[at] !== mark && text[at] !== "\n" && text[at] !== "\r") at++;
      if (at > rest) value += text.slice(rest, at);
    } else {
      const start = at;
      while (at < text.length && text[at] !== mark && text[at] !== "\n" && text[at] !== "\r") at++;
      value = text.slice(start, at);
    }
    // ="0123" is how some systems keep the zeros of a number.
    const kept = /^="(.*)"$/s.exec(value);
    row.push(value === "" ? null : kept ? kept[1] : value.replace(/\r\n?/g, "\n"));
    if (at < text.length && text[at] === mark) {
      at++;
      continue;
    }
    if (at < text.length || row.length > 1 || row[0] !== null) rows.push(row);
    row = [];
    if (at >= text.length) break;
    at += text[at] === "\r" && text[at + 1] === "\n" ? 2 : 1;
  }
  return rows;
}
function guessMark(text: string): string {
  const lines = text.slice(0, 60_000).replace(/"(?:[^"]|"")*"/g, "").split(/\r\n?|\n/).filter((line) => line.trim()).slice(0, 40);
  let best = ",";
  let score = 0;
  for (const mark of ["\t", ";", ",", "|"]) {
    const counts = lines.map((line) => line.split(mark).length - 1);
    const usual = [...counts].sort((a, b) => a - b)[Math.floor(counts.length / 2)] ?? 0;
    if (!usual) continue;
    // The real one appears the same number of times in every line.
    const steady = counts.filter((amount) => amount === usual).length / counts.length;
    if (steady * (1 + Math.min(usual, 20) / 40) > score) {
      score = steady * (1 + Math.min(usual, 20) / 40);
      best = mark;
    }
  }
  return best;
}

/** Any spreadsheet. The name does not matter: many systems call .xls something that is a web page or a CSV. */
export function readSheets(bytes: Uint8Array): Sheet[] {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readZip(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return readXls(bytes);
  const text = readText(bytes);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008]/.test(text.slice(0, 4000))) throw new Error("unknown");
  if (/^\s*</.test(text.replace(/^\ufeff/, "")) && /<(?:\w+:)?(?:table|workbook)[\s>]/i.test(text)) return readMarkup(text);
  return [{ name: "", rows: readCsv(text) }];
}
/** Sheets with something in them, without blank ends. */
export async function readTables(file: Blob): Promise<Sheet[]> {
  const sheets = readSheets(new Uint8Array(await file.arrayBuffer()));
  for (const { rows } of sheets) while (rows.length && rows.at(-1)!.every(isBlank)) rows.pop();
  return sheets.filter(({ rows }) => rows.length);
}
/** The same, as the text a person sees. */
export async function openTable(file: Blob): Promise<{ sheets: { name: string; rows: string[][] }[] }> {
  return { sheets: (await readTables(file)).map(({ name, rows }) => ({ name, rows: rows.map((row) => Array.from(row, (cell) => show(cell ?? null))) })) };
}

const DATA = /@|^[\d\s()+$.,/:-]*\d[\d\s()+$.,/:%-]*$/;
/** Where the titles are: the row index, or -1 if the list starts with data. Files often open with a logo, a name and a date. */
export function findHeader(rows: Cell[][]): number {
  const top = rows.slice(0, 25);
  const used = (row: Cell[]) => row.reduce<number>((sum, cell) => sum + (isBlank(cell) ? 0 : 1), 0);
  const widths = rows.slice(0, 200).map(used).filter(Boolean).sort((a, b) => a - b);
  const usual = widths[Math.floor(widths.length / 2)] ?? 0;
  for (const [at, row] of top.entries()) {
    const filled = used(row);
    if (!filled || filled < Math.max(1, usual * 0.6)) continue;
    const cells = row.filter((cell) => !isBlank(cell));
    const words = cells.filter((cell) => typeof cell === "string" && !DATA.test(cell.trim()) && cell.trim().length <= 60);
    const names = new Set(words.map((cell) => fold(show(cell)).trim()));
    // Years or months as titles are fine as long as most are words.
    if (cells.some((cell) => isDate(cell) || (isStyled(cell) && !isDate(cell))) && words.length < cells.length * 0.6) return -1;
    if (names.size < cells.length * 0.6) return -1;
    if (knows([...names])) return at;
    // Words over words say nothing: a title is told apart by what is under it.
    const next = rows.slice(at + 1, at + 30);
    const differs = row.some((cell, column) => !isBlank(cell) && next.filter((other) => !isBlank(other[column]) && (typeof other[column] !== "string" || DATA.test(show(other[column]).trim()))).length > next.length * 0.5);
    return differs || names.size === cells.length ? at : -1;
  }
  return top.length ? -1 : 0;
}
const TITLES = /^(#|no|num|id|folio|clave|codigo|nombres?|names?|apellidos?|cliente|correo|e-?mail|mail|tel|telefonos?|celular|movil|whatsapp|phone|direccion|address|domicilio|ciudad|city|estado|state|fecha|date|edad|sexo|empresa|company|producto|cantidad|precio|total|importe|monto|curp|rfc|cp)\b/;
const knows = (names: string[]) => names.filter((name) => TITLES.test(name)).length >= Math.min(2, names.length);
