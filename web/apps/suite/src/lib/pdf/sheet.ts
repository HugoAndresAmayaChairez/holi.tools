import { strToU8, zipSync } from "fflate";

/** An Excel file written by hand: text, dates, money, links and any other value with its own format, and a header that stays in sight. */
export type Cell = { date: string } | { money: number } | { number: number } | { rate: number } | { value: number | boolean; format?: string } | { link: string; text: string } | string | null;
export interface Sheet {
  name: string;
  head: string[];
  widths: number[];
  rows: Cell[][];
  /** Columns, from 0, added up in a row above the header. The sum follows the filters. */
  sums?: number[];
}
// Excel rejects a file with control characters.
// eslint-disable-next-line no-control-regex
const safe = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const letter = (at: number): string => (at > 25 ? letter(Math.floor(at / 26) - 1) : "") + String.fromCharCode(65 + (at % 26));
const serial = (date: string) => Math.round(Date.parse(date) / 86_400_000) + 25569;
const isDate = (date: string) => /^\d{4}-\d\d-\d\d$/.test(date);

/** Number formats beyond the ones every file has, in the order of their styles. */
type Formats = Map<string, number>;
const STYLES = 8;
const styleOf = (format: string, formats: Formats): number => {
  if (!formats.has(format)) formats.set(format, STYLES + formats.size);
  return formats.get(format)!;
};

function cellOf(cell: Cell, at: string, formats: Formats): string {
  if (cell === null || cell === "") return "";
  if (typeof cell === "string") return `<c r="${at}" t="inlineStr" s="3"><is><t xml:space="preserve">${safe(cell.slice(0, 32_000))}</t></is></c>`;
  if ("value" in cell) {
    if (typeof cell.value === "boolean") return `<c r="${at}" t="b"><v>${Number(cell.value)}</v></c>`;
    return Number.isFinite(cell.value) ? `<c r="${at}"${cell.format ? ` s="${styleOf(cell.format, formats)}"` : ""}><v>${cell.value}</v></c>` : "";
  }
  if ("money" in cell) return `<c r="${at}" s="2"><v>${cell.money / 100}</v></c>`;
  if ("number" in cell) return `<c r="${at}"><v>${cell.number}</v></c>`;
  if ("rate" in cell) return `<c r="${at}" s="6"><v>${cell.rate}</v></c>`;
  if ("link" in cell) {
    // A formula holds up to 255 characters of text.
    if (cell.link.length > 250) return cellOf(cell.link, at, formats);
    const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;
    return `<c r="${at}" s="7" t="str"><f>${safe(`HYPERLINK(${quoted(cell.link)},${quoted(cell.text)})`)}</f><v>${safe(cell.text)}</v></c>`;
  }
  return isDate(cell.date) ? `<c r="${at}" s="1"><v>${serial(cell.date)}</v></c>` : cellOf(cell.date, at, formats);
}
function pageOf({ head, widths, rows, sums = [] }: Sheet, first: boolean, formats: Formats): string {
  const line0 = sums.length ? 2 : 1;
  const last = rows.length + line0;
  const top = head.map((name, at) => `<c r="${letter(at)}${line0}" t="inlineStr" s="4"><is><t>${safe(name)}</t></is></c>`).join("");
  const body = rows.map((row, line) => `<row r="${line + line0 + 1}">${row.map((cell, at) => cellOf(cell, `${letter(at)}${line + line0 + 1}`, formats)).join("")}</row>`).join("");
  const total = (at: number) => rows.reduce((all, row) => {
    const cell = row[at];
    return cell && typeof cell === "object" && "money" in cell ? all + cell.money : all;
  }, 0) / 100;
  const sum = sums.length ? `<row r="1">${sums.map((at) => `<c r="${letter(at)}1" s="5"><f>SUBTOTAL(109,${letter(at)}3:${letter(at)}${Math.max(3, last)})</f><v>${total(at)}</v></c>`).join("")}</row>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView${first ? ' tabSelected="1"' : ""} workbookViewId="0"><pane ySplit="${line0}" topLeftCell="A${line0 + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((width, at) => `<col min="${at + 1}" max="${at + 1}" width="${width}" customWidth="1"/>`).join("")}</cols><sheetData>${sum}<row r="${line0}">${top}</row>${body}</sheetData><autoFilter ref="A${line0}:${letter(head.length - 1)}${last}"/></worksheet>`;
}
/** Excel allows 31 characters, none of these, and no name twice. */
function names(sheets: Sheet[]): string[] {
  const taken = new Set<string>();
  return sheets.map(({ name }) => {
    const base = name.replace(/[\\/?*[\]:']/g, " ").trim() || "Hoja";
    for (let copy = 1; ; copy++) {
      const end = copy > 1 ? ` ${copy}` : "";
      const made = base.slice(0, 31 - end.length) + end;
      if (taken.has(made.toLowerCase())) continue;
      taken.add(made.toLowerCase());
      return made;
    }
  });
}
export function workbook(sheets: Sheet[]): Uint8Array {
  const open = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const kind = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pack = "http://schemas.openxmlformats.org/package/2006";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const formats: Formats = new Map();
  const pages = sheets.map((sheet, at) => pageOf(sheet, at === 0, formats));
  const own = [...formats.keys()];
  const files: Record<string, string> = {
    "[Content_Types].xml": `${open}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_, at) => `<Override PartName="/xl/worksheets/sheet${at + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${open}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${kind}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${open}<workbook xmlns="${main}" xmlns:r="${kind}"><sheets>${names(sheets).map((name, at) => `<sheet name="${safe(name)}" sheetId="${at + 1}" r:id="rId${at + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${open}<Relationships xmlns="${pack}/relationships">${sheets.map((_, at) => `<Relationship Id="rId${at + 1}" Type="${kind}/worksheet" Target="worksheets/sheet${at + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${kind}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${open}<styleSheet xmlns="${main}"><numFmts count="${2 + own.length}"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00"/>${own.map((format, at) => `<numFmt numFmtId="${166 + at}" formatCode="${safe(format)}"/>`).join("")}</numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0B63B5"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDDF3E4"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${STYLES + own.length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>${own.map((_, at) => `<xf numFmtId="${166 + at}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  pages.forEach((page, at) => (files[`xl/worksheets/sheet${at + 1}.xml`] = page));
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
}
/** Commas and a mark at the start, so Excel reads the accents. */
export function csv({ head, rows }: Pick<Sheet, "head" | "rows">): string {
  const say = (cell: Cell) => {
    if (cell === null) return "";
    if (typeof cell !== "string" && "value" in cell) return String(cell.value);
    if (typeof cell !== "string") return "money" in cell ? (cell.money / 100).toFixed(2) : "date" in cell ? cell.date : "link" in cell ? cell.link : String("rate" in cell ? cell.rate : cell.number);
    // A description that starts like a formula must stay text.
    // The same after a ";", which some programs take as the next cell.
    // A phone with its country or a negative amount does nothing by itself, and other programs need it as it is.
    const text = /^[+-]?[\d ().,]+(?: ext\. \d+)?$|^-+$/.test(cell) ? cell : cell.replace(/(^|[;\t\r\n] *)(?=[=+\-@\t\r])/g, "$1'");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `\ufeff${[head, ...rows].map((row) => row.map(say).join(",")).join("\r\n")}\r\n`;
}
