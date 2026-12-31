import { LANG } from "../i18n";

/** What a cell holds. A number with a format keeps it, so money, dates and postal codes look the same on the way out. */
export interface Styled {
  n: number;
  /** An Excel number format, such as `0.00%` or `dd/mm/yyyy`. Dates are days since 1899-12-30. */
  f: string;
}
export type Cell = string | number | boolean | Styled | null;
export interface Sheet {
  name: string;
  rows: Cell[][];
  /** Hidden in the original program. */
  hidden?: boolean;
}

export const fold = (text: string): string => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const isStyled = (cell: Cell): cell is Styled => typeof cell === "object" && cell !== null;
export const isBlank = (cell: Cell | undefined): boolean => cell === null || cell === undefined || (typeof cell === "string" && !cell.trim());

const formats = new Map<string, { date: boolean; day: boolean; time: boolean }>();
/** Whether a format shows a day, a time or neither. */
export function formatOf(f: string): { date: boolean; day: boolean; time: boolean } {
  let found = formats.get(f);
  if (!found) {
    const bare = f.split(";")[0].replace(/"[^"]*"|\\.|_.|\*./g, "").replace(/\[(?!h|m|s)[^\]]*\]/gi, "");
    const code = !/general/i.test(bare) && /[dmyhs]/i.test(bare) && !/[#0?]/.test(bare.replace(/[hms]\.0+/gi, ""));
    found = { date: code, day: code && /[dy]|mmm/i.test(bare), time: code && /[hs]/i.test(bare) };
    formats.set(f, found);
  }
  return found;
}
export const isDate = (cell: Cell): cell is Styled => isStyled(cell) && formatOf(cell.f).date;

const two = (value: number) => String(value).padStart(2, "0");
/** Year, month, day, hour and minute of an Excel date. */
export function moment(n: number) {
  const at = new Date(Math.round((n - 25569) * 86_400) * 1000);
  return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate(), hour: at.getUTCHours(), minute: at.getUTCMinutes(), second: at.getUTCSeconds() };
}
export const serial = (year: number, month: number, day: number): number => Date.UTC(year, month - 1, day) / 86_400_000 + 25569;

const TRUTH = { en: ["FALSE", "TRUE"], es: ["FALSO", "VERDADERO"], pt: ["FALSO", "VERDADEIRO"], fr: ["FAUX", "VRAI"], de: ["FALSCH", "WAHR"], it: ["FALSO", "VERO"] }[LANG];
const plainNumber = (n: number) => (Math.abs(n) >= 1e21 || (n !== 0 && Math.abs(n) < 1e-6) ? String(n) : String(Number(n.toPrecision(15))));
const money = new Map<string, Intl.NumberFormat>();
/** The text a person sees in a cell. */
export function show(cell: Cell): string {
  if (cell === null) return "";
  if (typeof cell === "string") return cell;
  if (typeof cell === "number") return plainNumber(cell);
  if (typeof cell === "boolean") return TRUTH[Number(cell)];
  const { n, f } = cell;
  const kind = formatOf(f);
  if (kind.date) {
    const { year, month, day, hour, minute, second } = moment(n);
    const time = `${two(hour)}:${two(minute)}${second ? `:${two(second)}` : ""}`;
    if (!kind.day) return /\[h/i.test(f) ? `${Math.floor(n * 24 + 1e-9)}:${two(minute)}` : time;
    const date = /^\W*y/i.test(f) ? `${year}-${two(month)}-${two(day)}` : /^\W*m/i.test(f) ? `${two(month)}/${two(day)}/${year}` : `${two(day)}/${two(month)}/${year}`;
    return kind.time && n % 1 ? `${date} ${time}` : date;
  }
  if (/^0{2,}$/.test(f) && Number.isInteger(n) && n >= 0) return String(n).padStart(f.length, "0");
  const code = f.split(";")[0];
  const digits = /\.(0+)/.exec(code)?.[1].length ?? 0;
  if (/%/.test(code)) return `${(n * 100).toFixed(digits)}%`;
  if (!/[0#]/.test(code) || /E[+-]/i.test(code)) return plainNumber(n);
  if (/0[-\s()]+0/.test(code)) return plainNumber(n);
  const group = /[#0],[#0]/.test(code);
  const key = `${digits}${group}`;
  if (!money.has(key)) money.set(key, new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: group }));
  const sign = /\[\$([^\]-]*)|"([^"]*)"|(R\$|[$€£])/.exec(code);
  const mark = sign ? (sign[1] ?? sign[2] ?? sign[3]).trim() : "";
  return `${n < 0 ? "-" : ""}${/^(R?\$|[€£¥])$/.test(mark) ? mark : ""}${money.get(key)!.format(Math.abs(n))}`;
}
