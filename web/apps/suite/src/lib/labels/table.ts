/** The list that fills the labels, always as the text a person sees. `lib/lists` opens the files. */
import { cells } from "../qr/batch";
import { findHeader } from "../lists/read";
import { plain } from "../tools";

export interface Table {
  head: string[];
  rows: string[][];
}
export interface Sheet {
  name: string;
  rows: string[][];
}

/* ---------- roles ---------- */
export type Role = "name" | "detail" | "place" | "code" | "price" | "photo" | "copies";
const ROLES: [Role, RegExp][] = [
  ["photo", /^(foto|fotos|fotografia|imagen|retrato|photo|picture|image)\b/],
  ["copies", /^(copias|cantidad|piezas|cant|copies|quantity|qty)\b/],
  ["price", /^(precio|costo|importe|price|cost)\b/],
  ["code", /^(codigo|clave|sku|folio|matricula|id|no|num|numero|enlace|liga|link|url|qr|correo|email|e-mail|mail|code|barcode|number)\b/],
  ["name", /^(nombre|nombres|name|full name|asistente|invitado|alumno|empleado|participante|producto|articulo|attendee|guest|product|item|destinatario)\b/],
  ["place", /^(empresa|escuela|institucion|organizacion|area|departamento|grupo|grado|ciudad|estado|pais|company|school|organization|department|team|group|city|state|country)\b/],
  ["detail", /^(puesto|cargo|rol|titulo|ocupacion|apellido|apellidos|direccion|calle|colonia|domicilio|telefono|descripcion|presentacion|tipo|talla|color|mesa|job|role|position|title|address|street|phone|description|size|table|last name)\b/],
];
export function roleOf(title: string): Role | null {
  const text = plain(title);
  return ROLES.find(([, test]) => test.test(text))?.[0] ?? null;
}
/** Position of the first column with each role. Without a known name, the first column is the name. */
export function columnsOf(head: string[]): Partial<Record<Role, number>> {
  const found: Partial<Record<Role, number>> = {};
  head.forEach((title, at) => {
    const role = roleOf(title);
    if (role && found[role] === undefined) found[role] = at;
  });
  const free = () => head.findIndex((title, at) => !roleOf(title) && !Object.values(found).includes(at));
  if (found.name === undefined) {
    const at = free();
    found.name = at < 0 ? 0 : at;
  }
  if (found.detail === undefined && found.place === undefined && found.price === undefined) {
    const at = free();
    if (at >= 0) found.detail = at;
  }
  return found;
}

/* ---------- text ---------- */
/** Does the first line name the columns? */
export function hasHead(rows: string[][]): boolean {
  if (rows.length < 2) return false;
  const [first] = rows;
  const named = first.filter((cell) => cell && roleOf(cell) && cell.length < 30).length;
  return named > 0 && named * 3 >= first.filter(Boolean).length;
}
/** A sheet without the logo, name and date many files open with, and whether what is left starts with titles. */
export function startOf(rows: string[][]): { rows: string[][]; head: boolean } {
  const at = findHeader(rows);
  if (at < 0) return { rows, head: false };
  const left = rows.slice(at);
  // In a single column of names, the first one is a person and not a title.
  const wide = left[0].filter(Boolean).length > 1;
  return hasHead(left) || wide ? { rows: left, head: true } : { rows, head: false };
}
export function splitText(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const many = (mark: string) => first.split(mark).length - 1;
  const mark = first.includes("\t") ? "\t" : many(";") && many(";") >= many(",") ? ";" : ",";
  return cells(text, mark);
}
/** A table with names for every column, none of them empty or repeated. */
export function toTable(rows: string[][], head: boolean, column: (at: number) => string): Table {
  const used = rows.filter((row) => row.some((cell) => cell.trim()));
  const wide = Math.max(1, ...used.map((row) => row.length));
  // Columns with nothing in them are leftovers of the sheet.
  const keep = Array.from({ length: wide }, (_, at) => at).filter((at) => used.some((row) => row[at]?.trim()));
  if (!keep.length) keep.push(0);
  const taken = new Set<string>();
  const titles = keep.map((at, place) => {
    // Braces would end the {Column} mark.
    const base = (head && used[0]?.[at]?.replace(/[{}\s]+/g, " ").trim()) || column(place + 1);
    let title = base;
    for (let copy = 2; taken.has(plain(title)); copy++) title = `${base} ${copy}`;
    taken.add(plain(title));
    return title;
  });
  return { head: titles, rows: used.slice(head ? 1 : 0).map((row) => keep.map((at) => (row[at] ?? "").trim())) };
}
/** Back to text for the editor, one row per line. */
export function toText({ head, rows }: Table): string {
  const cell = (text: string) => (/["\t\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  return [head, ...rows].map((row) => row.map(cell).join("\t")).join("\n");
}
