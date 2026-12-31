import { serial, type Cell, type Sheet } from "./cell";

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü", iexcl: "¡", iquest: "¿", ordm: "º", ordf: "ª", deg: "°", euro: "€" };
export const decode = (text: string): string =>
  text.includes("&")
    ? text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, number?: string, name?: string) => {
        if (name) return NAMED[name] ?? all;
        const code = hex ? parseInt(hex, 16) : Number(number);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      })
    : text;
export const attribute = (list: string, name: string): string | undefined => {
  const found = new RegExp(`(?:^|[\\s:])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(list);
  return found ? decode(found[1] ?? found[2]) : undefined;
};

export interface Tag {
  /** Lowercase and without its prefix. */
  name: string;
  attributes: string;
  open: boolean;
  /** Opens and closes by itself. */
  alone: boolean;
  /** Text up to the next tag, still coded. */
  text: string;
}
/** Every tag in order. Enough for spreadsheets, and it needs no document, so it runs in a worker. */
export function tags(source: string, each: (tag: Tag) => void): void {
  const text = source.includes("<![CDATA[")
    ? source.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inside: string) => inside.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
    : source;
  const pattern = /<!--[\s\S]*?-->|<(\/?)(?:[\w.-]+:)?([a-zA-Z][\w.-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>([^<]*)/g;
  for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
    if (!found[2]) continue;
    const attributes = found[3];
    each({ name: found[2].toLowerCase(), attributes, open: !found[1], alone: attributes.endsWith("/"), text: found[4] });
  }
}

const ROWS = new Set(["tr", "row", "table-row"]);
const CELLS = new Set(["td", "th", "cell", "table-cell", "covered-table-cell"]);
const day = (text: string): Cell => {
  const found = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?/.exec(text);
  if (!found) return text;
  const [, year, month, date, hour = 0, minute = 0, second = 0] = found.map(Number) as number[];
  const part = ((hour || 0) * 3600 + (minute || 0) * 60 + (second || 0)) / 86_400;
  return { n: serial(year, month, date) + part, f: part ? "dd/mm/yyyy hh:mm" : "dd/mm/yyyy" };
};

/** Tables of a web page saved as .xls, of OpenDocument and of the XML that Excel 2003 wrote. */
export function readMarkup(source: string): Sheet[] {
  const sheets: Sheet[] = [];
  const kind = /<(?:\w+:)?spreadsheet[\s>]/.test(source) ? "ods" : /<(?:\w+:)?Workbook[\s>]/.test(source) ? "xml" : "html";
  let rows: Cell[][] | null = null;
  let row: Cell[] | null = null;
  /** Cells that reach down from a row above. */
  let below: number[] = [];
  let repeatRow = 1;
  let cell: { words: string; value?: Cell; times: number; down: number; line: number; money?: boolean } | null = null;
  let skip = 0;
  let sheetName = "";
  const close = () => {
    if (!cell || !row) return;
    const words = kind === "html" ? cell.words.replace(/[ \t\r\n]*\n[ \t\r\n]*/g, "\n").trim() : cell.words;
    let value = cell.value ?? (words === "" ? null : words);
    // OpenDocument keeps formats far from the cell, but it writes what was on screen.
    if (kind === "ods" && typeof value === "number") {
      if (/^0\d+$/.test(words)) value = { n: value, f: "0".repeat(words.length) };
      else if (cell.money) value = { n: value, f: "$#,##0.00" };
    }
    // Blank ends of a sheet can say that they repeat a million times.
    const times = value === null ? Math.min(cell.times, 2000) : Math.min(cell.times, 16_384);
    for (let at = 0; at < times; at++) {
      while (below[row.length] > 0) {
        below[row.length]--;
        row.push(null);
      }
      if (cell.down > 1) below[row.length] = cell.down - 1;
      row.push(kind === "html" && at ? null : value);
    }
    cell = null;
  };
  const endRow = () => {
    close();
    if (!row || !rows) return;
    while (row.length && row.at(-1) === null) row.pop();
    const times = row.length ? repeatRow : Math.min(repeatRow, 1);
    for (let at = 0; at < Math.min(times, 1_048_576); at++) rows.push(row);
    row = null;
  };
  tags(source, ({ name, attributes, open, alone, text }) => {
    if (name === "annotation" || name === "style" || name === "script") {
      if (!alone) skip = Math.max(0, skip + (open ? 1 : -1));
      return;
    }
    if (skip) return;
    if (name === "table") {
      // Pages use tables inside tables to place things: the inner one is the data.
      if (open) {
        endRow();
        rows = [];
        below = [];
        sheets.push({ name: kind === "ods" ? (attribute(attributes, "name") ?? "") : sheetName, rows });
      } else {
        endRow();
        rows = null;
      }
    } else if (name === "worksheet" && open) sheetName = attribute(attributes, "name") ?? "";
    else if (ROWS.has(name)) {
      endRow();
      if (!open || !rows) return;
      if (kind === "xml") for (let index = Number(attribute(attributes, "index") ?? 0); rows.length < index - 1; ) rows.push([]);
      repeatRow = Number(attribute(attributes, "number-rows-repeated") ?? 1);
      row = [];
      if (alone) endRow();
    } else if (CELLS.has(name)) {
      close();
      if (!open || !row) return;
      if (kind === "xml") for (let index = Number(attribute(attributes, "index") ?? 0); row.length < index - 1; ) row.push(null);
      cell = { words: "", times: Number(attribute(attributes, kind === "html" ? "colspan" : "number-columns-repeated") ?? 1), down: kind === "html" ? Number(attribute(attributes, "rowspan") ?? 1) : 1, line: 0 };
      if (kind === "ods") {
        const type = attribute(attributes, "value-type");
        if (type === "float" || type === "currency") {
          cell.value = Number(attribute(attributes, "value"));
          cell.money = type === "currency";
        } else if (type === "percentage") cell.value = { n: Number(attribute(attributes, "value")), f: "0.00%" };
        else if (type === "date") cell.value = day(attribute(attributes, "date-value") ?? "");
        else if (type === "boolean") cell.value = attribute(attributes, "boolean-value") === "true";
      } else if (kind === "html") cell.words = decode(text);
      if (alone) close();
    } else if (cell) {
      if (kind === "xml" && name === "data" && open) {
        const type = attribute(attributes, "type");
        const words = decode(text);
        if (type === "Number") cell.value = Number(words);
        else if (type === "DateTime") cell.value = day(words);
        else if (type === "Boolean") cell.value = words === "1";
        else cell.words = words;
      } else if (kind === "ods") {
        if (name === "p" && open && cell.line++) cell.words += "\n";
        if (name === "s" && open) cell.words += " ".repeat(Math.min(100, Number(attribute(attributes, "c") ?? 1)));
        cell.words += decode(text);
      } else {
        if (kind === "html" && ((name === "br" && open) || (name === "p" && !open) || (name === "div" && !open))) cell.words += "\n";
        cell.words += decode(text);
      }
    }
  });
  return sheets;
}
