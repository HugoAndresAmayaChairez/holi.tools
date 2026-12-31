import { csv as sheetCsv, workbook, type Cell as Out, type Sheet as Page } from "../pdf/sheet";
import { fold, isStyled, show, type Cell } from "./cell";
import { readPhone, writePhone } from "./fix";
import { groupOf } from "./kind";
import type { Column, Row } from "./plan";

const out = (cell: Cell): Out => (cell === null || typeof cell === "string" ? cell : isStyled(cell) ? { value: cell.n, format: cell.f } : { value: cell });
/** Columns a person can read without dragging their edges. */
export const widthOf = (name: string, cells: Cell[]): number => Math.min(60, Math.max(8, ...[name, ...cells.map(show)].map((text) => Math.min(60, Math.max(...text.split("\n").map((line) => line.length))) + 3)));
export const pageOf = (name: string, columns: { name: string }[], rows: Cell[][]): Page => ({
  name,
  head: columns.map((column) => column.name),
  widths: columns.map((column, at) => widthOf(column.name, rows.slice(0, 300).map((row) => row[at]))),
  rows: rows.map((row) => row.map(out)),
});
export const writeXlsx = (pages: Page[]): Uint8Array => workbook(pages);
export const writeCsv = (columns: { name: string }[], rows: Cell[][]): string => sheetCsv({ head: columns.map(({ name }) => name), rows: rows.map((row) => row.map((cell) => (cell === null ? null : show(cell)))) });

const line = (text: string) => text.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
/** Phones and Gmail read this and add everyone at once. Numbers carry their country, so they also work abroad and in WhatsApp. */
export function writeCards(columns: Column[], rows: Row[], country: string): { text: string; people: number } {
  const at = (test: (column: Column) => boolean) => columns.flatMap((column, place) => (test(column) ? [place] : []));
  const titled = (group: string) => at(({ name, from }) => groupOf(name) === group || (from.length > 0 && groupOf(from[0].title) === group));
  const [last, phones, mails, company, address, birth, city] = [titled("last"), at(({ kind }) => kind === "phone"), at(({ kind }) => kind === "email"), titled("company"), titled("address"), titled("birth"), titled("city")];
  const first = at(({ kind }) => kind === "name").filter((place) => !last.includes(place));
  const cards: string[] = [];
  for (const { cells } of rows) {
    const say = (places: number[]) => places.map((place) => show(cells[place]).replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
    const numbers = phones.flatMap((place) => show(cells[place]).split(" / ")).filter((text) => /\d{5}/.test(text.replace(/\D/g, "")));
    const addresses = mails.map((place) => show(cells[place])).filter((text) => text.includes("@"));
    if (!numbers.length && !addresses.length) continue;
    const name = [say(first), say(last)].filter(Boolean).join(" ") || say(company) || numbers[0] || addresses[0];
    const card = ["BEGIN:VCARD", "VERSION:3.0", `N:${line(say(last))};${line(say(first) || (say(last) ? "" : name))};;;`, `FN:${line(name)}`];
    for (const number of numbers) {
      const phone = readPhone(number, country);
      const [main, extension] = (phone ? writePhone(phone, country, "world") : number).split(" ext. ");
      card.push(`TEL;TYPE=CELL:${line(main.replace(/ /g, ""))}${extension ? `;ext=${extension}` : ""}`);
    }
    for (const mail of addresses) card.push(`EMAIL;TYPE=INTERNET:${line(mail)}`);
    if (say(company)) card.push(`ORG:${line(say(company))}`);
    if (say(address) || say(city)) card.push(`ADR;TYPE=HOME:;;${line(say(address))};${line(say(city))};;;`);
    const born = birth.map((place) => cells[place]).find(isStyled);
    if (born) card.push(`BDAY:${new Date((born.n - 25569) * 86_400_000).toISOString().slice(0, 10)}`);
    cards.push([...card, "END:VCARD"].map(wrap).join("\r\n"));
  }
  return { text: cards.join("\r\n") + (cards.length ? "\r\n" : ""), people: cards.length };
}
/** Lines of the standard are up to 75 bytes; the next one starts with a space. */
function wrap(text: string): string {
  const parts: string[] = [];
  let part = "";
  let size = 0;
  for (const letter of text) {
    const code = letter.codePointAt(0)!;
    const bytes = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (size + bytes > 74) {
      parts.push(part);
      part = "";
      size = 0;
    }
    part += letter;
    size += bytes;
  }
  return [...parts, part].join("\r\n ");
}
export const canCard = (columns: Column[]): boolean => columns.some(({ kind }) => kind === "phone" || kind === "email");
export const safeName = (name: string): string => fold(name).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
