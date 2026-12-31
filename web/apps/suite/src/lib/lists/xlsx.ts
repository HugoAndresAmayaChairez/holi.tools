import { unzipSync } from "fflate";
import { formatOf, type Cell, type Sheet } from "./cell";
import { attribute, decode, readMarkup, tags } from "./markup";

/** Number formats that Excel knows by number and does not write in the file. */
export const BUILT_IN: Record<number, string> = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 5: "$#,##0", 6: "$#,##0", 7: "$#,##0.00", 8: "$#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??", 14: "dd/mm/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "dd/mm/yyyy h:mm", 37: "#,##0", 38: "#,##0", 39: "#,##0.00", 40: "#,##0.00", 41: "#,##0", 42: "$#,##0", 43: "#,##0.00", 44: "$#,##0.00", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "0.0E+0" };
/** A number as its format presents it. General and text formats add nothing. */
export function dress(n: number, f: string | undefined, old = false): Cell {
  if (!f || f === "@" || /^general$/i.test(f)) return n;
  return { n: old && formatOf(f).day ? n + 1462 : n, f };
}
// Excel codes the characters XML forbids, such as _x000D_.
const clean = (text: string) => (text.includes("_x") ? text.replace(/_x([\da-f]{4})_/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16))) : text).replace(/\r\n?/g, "\n");
const columnOf = (ref: string) => {
  let at = 0;
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i) & ~32;
    if (code < 65 || code > 90) break;
    at = at * 26 + code - 64;
  }
  return at - 1;
};

/** XLSX, XLSM and OpenDocument: a ZIP with XML inside. */
export function readZip(bytes: Uint8Array): Sheet[] {
  let total = 0;
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      const wanted = /(^|\/)(workbook|styles|sharedStrings|sheet[^/]*)\.xml$|worksheets\/[^/]+\.xml$|_rels\/workbook\.xml\.rels$|^content\.xml$|^xl\/workbook\.bin$/i.test(name);
      if (wanted) total += originalSize;
      if (total > 1_500_000_000) throw new Error("big");
      return wanted;
    },
  });
  const text = (name: string): string => {
    const found = Object.keys(files).find((file) => file.toLowerCase() === name.toLowerCase());
    if (!found) return "";
    const raw = files[found];
    return new TextDecoder(raw[0] === 0xff && raw[1] === 0xfe ? "utf-16le" : "utf-8").decode(raw);
  };
  if (files["content.xml"]) return readMarkup(text("content.xml"));
  if (Object.keys(files).some((name) => /workbook\.bin$/i.test(name))) throw new Error("xlsb");
  const book = Object.keys(files).find((name) => /(^|\/)workbook\.xml$/i.test(name));
  if (!book) throw new Error("unknown");
  const root = book.slice(0, book.lastIndexOf("/") + 1);
  const paths = new Map<string, string>();
  tags(text(`${root}_rels/workbook.xml.rels`), ({ name, attributes, open }) => {
    if (name !== "relationship" || !open) return;
    const target = attribute(attributes, "Target") ?? "";
    paths.set(attribute(attributes, "Id") ?? "", target.startsWith("/") ? target.slice(1) : root + target.replace(/^\.\//, ""));
  });
  const list: { name: string; path: string; hidden: boolean }[] = [];
  let old = false;
  tags(text(book), ({ name, attributes, open }) => {
    if (!open) return;
    if (name === "workbookpr") old = /^(1|true)$/.test(attribute(attributes, "date1904") ?? "");
    if (name === "sheet") list.push({ name: attribute(attributes, "name") ?? "", path: paths.get(/\w+:id\s*=\s*["']([^"']+)/.exec(attributes)?.[1] ?? "") ?? "", hidden: /hidden/i.test(attribute(attributes, "state") ?? "") });
  });
  const strings = readStrings(text(`${root}sharedStrings.xml`));
  const formats = readFormats(text(`${root}styles.xml`));
  return list.filter(({ path }) => /worksheets\//i.test(path)).map(({ name, path, hidden }) => ({ name, hidden, rows: readRows(text(path), strings, formats, old) }));
}

function readStrings(xml: string): string[] {
  const strings: string[] = [];
  let words = "";
  let sound = false;
  tags(xml, ({ name, open, alone, text }) => {
    if (name === "si") {
      if (open) words = "";
      if (!open || alone) strings.push(clean(words));
    } else if (name === "rph") sound = open && !alone;
    else if (name === "t" && open && !alone && !sound) words += decode(text);
  });
  return strings;
}
function readFormats(xml: string): (string | undefined)[] {
  const own = new Map<number, string>();
  const formats: (string | undefined)[] = [];
  let inside = false;
  tags(xml, ({ name, attributes, open }) => {
    if (name === "numfmt" && open) own.set(Number(attribute(attributes, "numFmtId")), attribute(attributes, "formatCode") ?? "");
    else if (name === "cellxfs") inside = open;
    else if (name === "xf" && open && inside) {
      const id = Number(attribute(attributes, "numFmtId") ?? 0);
      formats.push(own.get(id) ?? BUILT_IN[id]);
    }
  });
  return formats;
}
function readRows(xml: string, strings: string[], formats: (string | undefined)[], old: boolean): Cell[][] {
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let column = -1;
  let type = "";
  let style = 0;
  let words = "";
  let reading = false;
  let sound = false;
  const put = () => {
    if (!reading) return;
    reading = false;
    let value: Cell = null;
    if (type === "s") value = words === "" ? null : (strings[Number(words)] ?? null);
    else if (type === "inlineStr" || type === "str") value = words === "" ? null : clean(words);
    else if (type === "b") value = words === "1";
    else if (type === "e") value = words || null;
    else if (type === "d") value = words;
    else if (words !== "" && Number.isFinite(Number(words))) value = dress(Number(words), formats[style], old);
    if (value === "") value = null;
    if (value === null) return;
    while (row.length < column) row.push(null);
    row[column] = value;
  };
  tags(xml, ({ name, attributes, open, alone, text }) => {
    if (name === "c") {
      put();
      if (!open) return;
      const ref = / r\s*=\s*["']([A-Za-z]+)/.exec(` ${attributes}`)?.[1];
      column = ref ? columnOf(ref) : column + 1;
      if (alone) return;
      type = / t\s*=\s*["'](\w+)/.exec(` ${attributes}`)?.[1] ?? "";
      style = Number(/ s\s*=\s*["'](\d+)/.exec(` ${attributes}`)?.[1] ?? 0);
      words = "";
      reading = true;
    } else if ((name === "v" || (name === "t" && !sound)) && open && reading) words += decode(text);
    else if (name === "rph") sound = open && !alone;
    else if (name === "row") {
      put();
      if (!open) return;
      const at = Number(/ r\s*=\s*["'](\d+)/.exec(` ${attributes}`)?.[1] ?? rows.length + 1);
      while (rows.length < at - 1) rows.push([]);
      row = [];
      rows.push(row);
      column = -1;
    }
  });
  put();
  return rows;
}
