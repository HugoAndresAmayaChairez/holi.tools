/** Movements out of a bank statement: from words with a place on the page to rows that add up. No pixels, no browser. */
export interface Word {
  text: string;
  x0: number;
  x1: number;
  /** Baseline, growing downwards. */
  y: number;
  size: number;
}
export type BankId = "bbva" | "banorte" | "santander" | "banamex" | "hsbc";
export const BANKS: Record<BankId, string> = { bbva: "BBVA", banorte: "Banorte", santander: "Santander", banamex: "Banamex", hsbc: "HSBC" };

export interface Movement {
  /** AAAA-MM-DD, or what the statement says when the year is unknown. */
  date: string;
  text: string;
  /** Money in cents. */
  out: number | null;
  in: number | null;
  balance: number | null;
  /** 1 is the first page. */
  page: number;
  /** "bad": the printed balance does not follow. "fixed": its column was read wrong and the balance set it right. */
  mark?: "bad" | "fixed";
}
export interface Account {
  rows: Movement[];
  opening: number | null;
  closing: number | null;
  out: number;
  in: number;
  /** "ok" only when printed balances confirm every movement, from the first to the last, and nothing says otherwise. */
  check: "ok" | "bad" | "unknown";
  why: ("rows" | "totals" | "closing" | "skipped")[];
}
export interface Statement {
  bank: BankId | null;
  from: string;
  to: string;
  accounts: Account[];
  /** Why there is nothing: a scan, a scan with text guessed by a machine, letters without meaning, a month without movements, or no table. */
  trouble?: "scan" | "guessed" | "coded" | "empty" | "none";
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

/* ---------- lines ---------- */
interface Line {
  words: Word[];
  y: number;
  size: number;
  text: string;
}
export function linesOf(words: Word[]): Line[] {
  const lines: { words: Word[]; y: number; size: number }[] = [];
  for (const word of [...words].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const line = lines[lines.length - 1];
    const last = line && Math.abs(line.y - word.y) <= Math.max(1.5, Math.min(line.size, word.size) * 0.35) ? line : null;
    if (last && word.y - last.y < 12) last.words.push(word);
    else lines.push({ words: [word], y: word.y, size: word.size });
  }
  return lines.map(({ words: found, y, size }) => {
    const sorted = joinMoney(found.sort((a, b) => a.x0 - b.x0));
    return { words: sorted, y, size, text: plain(sorted.map((word) => word.text).join(" ")) };
  });
}
/** "$ 4 931.00" is one amount, not three words. */
function joinMoney(words: Word[]): Word[] {
  const out: Word[] = [];
  for (const word of words) {
    const last = out[out.length - 1];
    const near = last && word.x0 - last.x1 < word.size * 0.75;
    if (near && ((/^[-+]?\$$/.test(last.text) && /^[-\d.]/.test(word.text)) || (/^[-+]?\$ ?\d{1,3}(?:[ ,]\d{3})*$/.test(last.text) && /^\d{3}(?:[ ,]\d{3})*(?:\.\d\d)?$/.test(word.text)))) {
      out[out.length - 1] = { ...last, text: `${last.text}${/\$$/.test(last.text) ? "" : " "}${word.text}`, x1: word.x1 };
    } else if (near && /^[-(]\$?$/.test(last.text) && /^\$?\d[\d,]*\.\d\d\)?$/.test(word.text)) {
      out[out.length - 1] = { ...last, text: last.text + word.text, x1: word.x1 };
    } else out.push(word);
  }
  // "1 234.56" without a "$": only the decimals tell that it is money, so it is joined from the right.
  for (let at = out.length - 1; at > 0; at--) {
    const [before, word] = [out[at - 1], out[at]];
    if (word.x0 - before.x1 < word.size * 0.75 && /^\d{3}(?:[ ,]\d{3})*\.\d\d[-)]?$/.test(word.text) && /^[-(]?\$?\d{1,3}$/.test(before.text)) {
      out.splice(at - 1, 2, { ...before, text: `${before.text} ${word.text}`, x1: word.x1 });
    }
  }
  return out;
}
const MONEY = /^([-+(]?)\$?([-+]?)(\d{1,3}(?:[, ]\d{3}){1,4}|\d{1,13})?\.(\d\d)([-+)]?)$/;
export function cents(text: string): number | null {
  const found = MONEY.exec(text);
  if (!found) return null;
  const [, before, sign, whole = "0", rest, after] = found;
  const value = Number(whole.replace(/[, ]/g, "")) * 100 + Number(rest);
  return before === "-" || before === "(" || sign === "-" || after === "-" ? -value : value;
}

const lastMoney = (line: Line): number | null => line.words.reduce<number | null>((last, word) => cents(word.text) ?? last, null);

/* ---------- dates ---------- */
const MONTHS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const ENGLISH: Record<string, number> = { JAN: 1, APR: 4, AUG: 8, DEC: 12 };
const monthOf = (text: string): number => (/^\d+$/.test(text) ? Number(text) : MONTHS.indexOf(text.slice(0, 3)) + 1 || ENGLISH[text.slice(0, 3)] || 0);
const NAMES = "(?:ENE(?:RO)?|FEB(?:RERO)?|MAR(?:ZO)?|ABR(?:IL)?|MAYO?|JUN(?:IO)?|JUL(?:IO)?|AGO(?:STO)?|SEPT?(?:IEMBRE)?|OCT(?:UBRE)?|NOV(?:IEMBRE)?|DIC(?:IEMBRE)?|JAN|APR|AUG|DEC)";
const iso = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const real = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};
const century = (year: number) => (year < 100 ? 2000 + year : year);
const FULL = String.raw`(\d{1,2})(?: DE |[/\-. ])(${NAMES}|\d{1,2})(?: DE(?:L)? |[/\-. ])(\d{4}|\d{2})(?!\d)`;

interface Period {
  from: string;
  to: string;
}
export function periodOf(text: string): Period {
  const parts = (found: RegExpExecArray, at: number) => {
    const [day, month, year] = [Number(found[at]), monthOf(found[at + 1]), century(Number(found[at + 2]))];
    return month && year > 1990 && year < 2100 && real(year, month, day) ? iso(year, month, day) : "";
  };
  const both = new RegExp(`${FULL} ?(?:AL?|-|HASTA)(?: EL)? ?${FULL}`).exec(text);
  if (both) {
    const [from, to] = [parts(both, 1), parts(both, 4)];
    if (from && to && from <= to) return { from, to };
  }
  // "DEL 16/12 AL 15/01/2026": the first year goes without saying.
  const half = new RegExp(`(?:^|[^\\d/.\\-])(\\d{1,2})(?: DE |[/\\-. ])(${NAMES}|\\d{1,2}) ?(?:AL?|-|HASTA)(?: EL)? ?${FULL}`).exec(text);
  const close = half ? parts(half, 3) : "";
  if (half && close) {
    const [day, month, year] = [Number(half[1]), monthOf(half[2]), Number(close.slice(0, 4))];
    const from = [year, year - 1].filter((one) => month && real(one, month, day)).map((one) => iso(one, month, day)).find((one) => one <= close);
    if (from) return { from, to: close };
  }
  // "DEL 1 AL 31 DE MAYO DE 2026"
  const short = new RegExp(`(?:^|[^\\d/.\\-])(\\d{1,2}) AL ${FULL}`).exec(text);
  const end = short ? parts(short, 2) : "";
  if (short && end) return { from: `${end.slice(0, 8)}${short[1].padStart(2, "0")}`, to: end };
  const cut = new RegExp(`(?:CUENTA AL|CORTE(?: AL)?:?|PERIODO:?|HASTA(?: EL)?) ${FULL}`).exec(text);
  const last = cut ? parts(cut, 1) : "";
  if (!last) return { from: "", to: "" };
  const [year, month, day] = last.split("-").map(Number);
  const from = new Date(Date.UTC(year, month - 2, day + 1));
  // The end of a month closes that same month.
  const whole = !real(year, month, day + 1);
  return { from: whole ? iso(year, month, 1) : from.toISOString().slice(0, 10), to: last };
}
/** Statements often leave the year out, and a period can cross into January. */
function dated(day: number, month: number, year: number | null, period: Period): string {
  if (year !== null) return real(century(year), month, day) ? iso(century(year), month, day) : "";
  if (!period.to) return real(2024, month, day) ? `${String(day).padStart(2, "0")}/${MONTHS[month - 1]}` : "";
  const end = Date.parse(period.to);
  const options = [-1, 0, 1].map((off) => Number(period.to.slice(0, 4)) + off).filter((one) => real(one, month, day)).map((one) => iso(one, month, day));
  const middle = (Date.parse(period.from) + end) / 2;
  return options.sort((a, b) => Math.abs(Date.parse(a) - middle) - Math.abs(Date.parse(b) - middle))[0] ?? "";
}
const START = new RegExp(`^(\\d{1,2})(?:[/\\-. ]?)(${NAMES})(?:[/\\-. ](\\d{4}|\\d{2})(?!\\d))?(?= |$)|^(\\d{1,2})[/\\-](\\d{1,2})(?:[/\\-](\\d{4}|\\d{2}))?(?= |$)`);

/** The date a line starts with, and how many words it takes. */
function dateAt(line: Line, period: Period, dayOnly: boolean): { date: string; words: number } | null {
  const text = plain(line.words.slice(0, 3).map((word) => word.text).join(" "));
  const found = START.exec(text);
  if (found) {
    const [day, month] = found[1] ? [found[1], found[2]] : [found[4], found[5]];
    let year = found[3] ?? found[6];
    let words = found[0].split(" ").length;
    // In "31 DIC 02 ENE" the 02 is the day of a second date, not a year.
    if (year?.length === 2 && found[0].endsWith(` ${year}`)) {
      const next = plain(line.words[words]?.text ?? "");
      const far = period.to && Math.abs(Date.parse(dated(Number(day), monthOf(month), Number(year), period) || "1900-01-01") - Date.parse(period.to)) > 100 * 864e5;
      if (far || new RegExp(`^${NAMES}$`).test(next)) {
        year = "";
        words--;
      }
    }
    const date = dated(Number(day), monthOf(month), year ? Number(year) : null, period);
    if (date) return { date, words };
  }
  if (dayOnly && period.to && /^\d{1,2}$/.test(line.words[0].text)) {
    const day = Number(line.words[0].text);
    // The month is the one that puts that day inside the period.
    for (const month of [period.from, period.to]) {
      const [year, at] = month.split("-").map(Number);
      if (!day || !real(year, at, day)) continue;
      const date = iso(year, at, day);
      if (date >= period.from && date <= period.to) return { date, words: 1 };
    }
  }
  return null;
}

/* ---------- the header of the table ---------- */
interface Columns {
  out: Word;
  in: Word;
  balance: Word | null;
  /** BBVA prints a second balance, of settled money. */
  second: Word | null;
  dayOnly: boolean;
  /** Money starts here; amounts further left are part of the description. */
  left: number;
}
const OUT = /^(?:CARGOS?|RETIROS?|RETIROS?\/CARGOS?|CARGOS?\/RETIROS?)$/;
const IN = /^(?:ABONOS?|DEPOSITOS?|DEPOSITOS?\/ABONOS?|ABONOS?\/DEPOSITOS?)$/;
const BASE = /\b(?:FECHA|F E C H A|DIA|OPER|CONCEPTO|DESCRIPCION)\b/;

function columnsOf(lines: Line[], at: number): { columns: Columns; next: number } | null {
  const line = lines[at];
  const below = lines[at + 1];
  const tight = below && below.y - line.y < line.size * 2.2 ? below : null;
  for (const group of tight ? [[line], [line, tight]] : [[line]]) {
    const words = group.flatMap((one) => one.words);
    const text = group.map((one) => one.text).join(" ");
    if (!BASE.test(text) || group.some((one) => one.words.some((word) => cents(word.text) !== null))) continue;
    const find = (test: RegExp) => words.filter((word) => test.test(plain(word.text)));
    const [out, into] = [find(OUT), find(IN)];
    if (out.length !== 1 || into.length !== 1) continue;
    const right = Math.max(out[0].x1, into[0].x1);
    const settled = find(/^OPERACION$/).find((word) => word.x0 > right - 5);
    const balance = settled ?? find(/^SALDOS?$/).find((word) => word.x0 > right - 5) ?? null;
    const second = settled ? (find(/^LIQUIDACION$/).find((word) => word.x0 > settled.x0) ?? null) : null;
    // BBVA prints "FECHA SALDO" and the names of the columns on the next line.
    if (group.length === 1 && !balance && tight && /\bSALDO\b/.test(tight.text) && !cents(tight.text)) continue;
    const first = Math.min(out[0].x0, into[0].x0);
    return { columns: { out: out[0], in: into[0], balance, second, dayOnly: /\bDIA\b/.test(text), left: first - 30 }, next: at + group.length };
  }
  return null;
}
type Column = "out" | "in" | "balance" | "second";
function columnFor(word: Word, columns: Columns): Column {
  let best: Column = "out";
  let near = Infinity;
  for (const name of ["out", "in", "balance", "second"] as const) {
    const head = columns[name];
    if (!head) continue;
    // Amounts line up with the right edge of the name, or with its middle.
    const far = Math.min(Math.abs(word.x1 - head.x1), Math.abs(word.x0 + word.x1 - head.x0 - head.x1) / 2);
    if (far < near) [near, best] = [far, name];
  }
  return best;
}

/* ---------- reading ---------- */
const OPENING = /\bSALDO (?:FINAL DEL PERIODO ANTERIOR|ANTERIOR|INICIAL)\b/;
const END = /^(?:TOTAL(?:ES)?\b|SALDO MINIMO REQUERIDO|SALDO FINAL(?! DEL PERIODO ANTERIOR)|SALDO AL CORTE|RESUMEN\b|COMISIONES (?:EFECTIVAMENTE )?COBRADAS|DETALLES? (?:DE )?MOVIMIENTOS? (?:DE )?(?:INVERSION|DINERO)|OTROS PRODUCTOS|LE INFORMAMOS|CARGOS OBJETADOS|INFORMACION (?:SPEI|FISCAL))/;
const LEGAL = /(?:^| )(?:PAGINA|HOJA) ?:? ?\d+|INSTITUCION DE BANCA MULTIPLE|PASEO DE LA REFORMA|^CONTINUA\b|^NO\. (?:DE )?(?:CUENTA|CLIENTE)\b/;
const MARKS: [BankId, RegExp][] = [
  ["bbva", /BBVA (?:MEXICO|BANCOMER),? S\.? ?A|BBVA\.MX|BANCOMER\.COM/g],
  ["banorte", /BANCO MERCANTIL DEL NORTE|BANORTE\.COM/g],
  ["santander", /BANCO SANTANDER|SANTANDER\.COM\.MX/g],
  ["banamex", /BANCO NACIONAL DE MEXICO|(?:CITI)?BANAMEX,? S\.? ?A|(?:CITI)?BANAMEX\.COM/g],
  ["hsbc", /HSBC MEXICO|HSBC\.COM\.MX/g],
];
/** A transfer can name another bank, so only its own legal name and address count. */
export function bankOf(text: string): BankId | null {
  const scores = MARKS.map(([id, test]) => [id, text.match(test)?.length ?? 0] as const).sort((a, b) => b[1] - a[1]);
  return scores[0][1] ? scores[0][0] : null;
}

interface Draft {
  rows: Movement[];
  opening: number | null;
  totals: { out: number | null; in: number | null };
  /** The closing balance printed right under this table. */
  closing: number | null;
  /** Amounts under the columns of the table that belong to no movement. */
  skipped: number;
}

export function readStatement(pages: Word[][]): Statement {
  const all = pages.map(linesOf);
  const text = all.map((lines) => lines.map((line) => line.text).join("\n")).join("\n");
  const bank = bankOf(text);
  const period = periodOf(all.slice(0, 3).flat().map((line) => line.text).join(" "));
  const nothing = (trouble: Statement["trouble"]): Statement => ({ bank, ...period, accounts: [], trouble });
  const letters = text.replace(/\s/g, "");
  if (letters.length < 40 * pages.length && letters.length < 400) return nothing("scan");
  if ((letters.match(/[A-Z0-9]/g)?.length ?? 0) < letters.length * 0.5) return nothing("coded");

  const drafts: Draft[] = [];
  let columns: Columns | null = null;
  let draft: Draft | null = null;
  let row: Movement | null = null;
  /** Lines read since the last amount, for tables that print one date for several movements. */
  let loose: string[] = [];
  const begin = (): Draft => {
    const made: Draft = { rows: [], opening: null, totals: { out: null, in: null }, closing: null, skipped: 0 };
    drafts.push(made);
    row = null;
    return made;
  };

  /** Where the amounts of each column end: tells money of the table from money in any other text. */
  let ends: Partial<Record<Column, number>> = {};
  let done: Draft | null = null;
  let lost = 0;

  all.forEach((lines, number) => {
    const headed = lines.some((_, at) => columnsOf(lines, at));
    // The table may go on above a header, or without one: a date or an amount in its column says so.
    let on = !!draft;
    let after = -1;
    let sure = false;
    let bottom = 0;
    let foot = false;
    let edge: number | null = null;
    for (let at = 0; at < lines.length; at++) {
      const line = lines[at];
      const header = columnsOf(lines, at);
      if (header) {
        columns = header.columns;
        ends = {};
        done = null;
        on = sure = true;
        foot = false;
        draft ??= begin();
        at = header.next - 1;
        bottom = lines[at].y;
        continue;
      }
      if (!columns) continue;
      const start = dateAt(line, period, columns.dayOnly);
      const amounts = line.words.filter((word) => word.x1 > columns!.left && cents(word.text) !== null);
      const placed: Partial<Record<Column, number>> = {};
      let inside = false;
      let first = false;
      for (const word of amounts) {
        const column = columnFor(word, columns);
        placed[column] ??= cents(word.text)!;
        if ((column === "out" || column === "in") && ends[column] !== undefined && Math.abs(word.x1 - ends[column]!) < word.size * 0.5) inside = true;
        // The first amount of a column has only the name of the column to be compared with.
        if ((column === "out" || column === "in") && ends[column] === undefined && Math.abs(word.x1 - columns[column].x1) < word.size * 2.5) first = true;
      }
      if (!on || !draft) {
        if (!done) continue;
        if (at - after < 4 && after >= 0 && /^SALDO (?:FINAL|AL CORTE)/.test(line.text)) done.closing ??= lastMoney(line);
        // A movement after what looked like the end: the table was cut short.
        else if (start && inside) done.skipped++;
        continue;
      }
      if (!sure) {
        if (!inside && (headed || !(start || (first && draft.rows.length)))) continue;
        sure = true;
        // The description of the first movement may start a line or two above its amount.
        if (!start) {
          let top = at;
          while (top > 0 && at - top < 3 && lines[top].y - lines[top - 1].y < line.size * 2 && !LEGAL.test(lines[top - 1].text) && !lines[top - 1].words.some((word) => cents(word.text) !== null)) top--;
          loose = lines.slice(top, at).map((one) => one.words.map((word) => word.text).join(" "));
          if (row) row.text = [row.text, ...loose].join(" ").trim();
          bottom = line.y;
        }
      }

      if (OPENING.test(line.text) && !END.test(line.text)) {
        // A second opening balance is another account in the same file.
        if (draft.rows.length) draft = begin();
        const value = placed.balance ?? (amounts.length ? cents(amounts[amounts.length - 1].text) : null);
        draft.opening ??= value;
        row = null;
        bottom = line.y;
        continue;
      }
      if (END.test(line.text)) {
        if (/^TOTAL(?:ES)?\b/.test(line.text) && !/IMPORTE/.test(line.text) && placed.out !== undefined && placed.in !== undefined) draft.totals = { out: placed.out, in: placed.in };
        if (/^SALDO (?:FINAL|AL CORTE)/.test(line.text)) draft.closing ??= lastMoney(line);
        if (draft.rows.length || draft.opening !== null) {
          done = draft;
          after = at;
          draft = null;
        }
        on = false;
        row = null;
        continue;
      }
      // Notes to the customer close a page; nothing after them belongs to a movement.
      if (/^ESTIMAD[OA]\b.{0,6}\bCLIENTE\b/.test(line.text)) foot = true;
      const moves = placed.out !== undefined || placed.in !== undefined;
      // An address or a legal name inside a movement is part of it.
      if (LEGAL.test(line.text) && !start && !moves) continue;
      const own = start && (edge === null || Math.abs(line.words[0].x0 - edge) < 9) ? start : null;
      // Too far below to belong to the last movement: the foot of the page, amounts included.
      if (!own && (foot || (row && line.y - bottom > line.size * 4.5))) {
        if (inside) draft.skipped++;
        continue;
      }
      foot = false;
      let rest = line.words;
      if (own) {
        edge ??= line.words[0].x0;
        rest = rest.slice(own.words);
        // The settlement date next to the first one adds nothing.
        const again = rest.length ? dateAt({ ...line, words: rest }, period, false) : null;
        if (again) rest = rest.slice(again.words);
        row = { date: own.date, text: "", out: null, in: null, balance: null, page: number + 1 };
        draft.rows.push(row);
        loose = [];
      }
      if (!row) {
        if (moves) lost++;
        if (inside) draft.skipped++;
        continue;
      }
      const said = rest.filter((word) => !amounts.includes(word)).map((word) => word.text).join(" ").trim();
      if (moves && (row.out !== null || row.in !== null)) {
        // Another movement of the same day, without repeating the date.
        const mine = loose.join(" ");
        if (mine && row.text.endsWith(mine)) row.text = row.text.slice(0, -mine.length).trim();
        row = { date: row.date, text: mine, out: null, in: null, balance: null, page: number + 1 };
        draft.rows.push(row);
      }
      if (said) {
        row.text = `${row.text} ${said}`.trim();
        loose.push(said);
      }
      if (moves) {
        for (const word of amounts) ends[columnFor(word, columns)] = word.x1;
        row.out = placed.out ?? null;
        row.in = placed.in ?? null;
        loose = [];
      }
      if (placed.balance !== undefined) row.balance = placed.balance;
      bottom = line.y;
    }
  });

  const flat = text.replace(/\n/g, " ");
  const said = (test: string) => [...flat.matchAll(new RegExp(`${test}[^A-Z\\d(-]{0,12}([-(]? ?\\$? ?-?[\\d, ]*\\d?\\.\\d\\d[-)]?)(?!\\d)`, "g"))].map((found) => cents(found[1].replace(/ /g, ""))).filter((value) => value !== null);
  const openings = said("\\bSALDO (?:FINAL DEL PERIODO ANTERIOR|ANTERIOR|INICIAL)(?: DEL (?:PERIODO|MES))?");
  const closings = said("\\bSALDO (?:FINAL(?: DEL (?:PERIODO|MES)(?! ANTERIOR))?|AL CORTE)");
  const useful = drafts.filter((one) => one.rows.some((item) => item.out !== null || item.in !== null));
  // A bank never prints "6.191.62": a scanner guessed those letters, and it cannot be trusted with money.
  if ((text.match(/(?:^|[\s$])\d{1,3}(?:\.\d{3})+\.\d\d(?!\d)/gm)?.length ?? 0) > 2) return nothing("guessed");
  if (!useful.length) return nothing(columns && openings.length && closings.includes(openings[0]) && !lost ? "empty" : "none");
  if (useful.length === 1) {
    const [one] = useful;
    one.opening ??= openings[0] ?? null;
    one.totals.out ??= said("TOTAL IMPORTE CARGOS")[0] ?? null;
    one.totals.in ??= said("TOTAL IMPORTE ABONOS")[0] ?? null;
  }
  return { bank, ...period, accounts: useful.map((one) => settle(one, closings, useful.length === 1)) };
}

/** Follows the balance row by row. The printed balances decide; nothing is changed that they do not prove. */
export function settle({ rows: raw, opening, totals, closing: own, skipped }: Draft, all: number[], alone: boolean): Account {
  // With several accounts, a balance in the summary may be of any of them.
  const closings = own !== null ? [own] : all;
  const rows = raw.filter((row) => row.out !== null || row.in !== null || row.balance !== null || row.text).map((row) => ({ ...row }));
  for (const row of rows) {
    // A negative withdrawal is money that came back.
    if (row.out !== null && row.out < 0) [row.in, row.out] = [(row.in ?? 0) - row.out, null];
    else if (row.in !== null && row.in < 0) [row.out, row.in] = [(row.out ?? 0) - row.in, null];
  }
  let known = opening;
  let from = 0;
  let proved = 0;
  rows.forEach((row, at) => {
    if (row.balance === null) return;
    const part = rows.slice(from, at + 1);
    if (known !== null) {
      const off = row.balance - part.reduce((sum, one) => sum + (one.in ?? 0) - (one.out ?? 0), known);
      if (off) {
        const wrong = part.filter((one) => (one.out === null) !== (one.in === null) && 2 * ((one.out ?? 0) - (one.in ?? 0)) === off);
        if (wrong.length === 1) {
          [wrong[0].out, wrong[0].in] = [wrong[0].in, wrong[0].out];
          wrong[0].mark = "fixed";
        } else part.forEach((one) => (one.mark = "bad"));
      }
      proved = at + 1;
    }
    known = row.balance;
    from = at + 1;
  });
  const sum = (name: "out" | "in") => rows.reduce((all, row) => all + (row[name] ?? 0), 0);
  const [out, into] = [sum("out"), sum("in")];
  const printed = known;
  const closing = printed === null ? null : rows.slice(from).reduce((all, row) => all + (row.in ?? 0) - (row.out ?? 0), printed);
  const why: Account["why"] = [];
  if (rows.some((row) => row.mark === "bad")) why.push("rows");
  if ((totals.out !== null && totals.out !== out) || (totals.in !== null && totals.in !== into)) why.push("totals");
  if (skipped) why.push("skipped");
  if (closing !== null && closings.length && !closings.includes(closing)) why.push("closing");
  const summed = totals.out !== null && totals.in !== null;
  const ended = closing !== null && closings.includes(closing) && (alone || own !== null);
  // Moving an amount to the other column can hide a missing movement; only the printed totals rule that out.
  const sure = opening !== null && (proved === rows.length || ended) && (summed || !rows.some((row) => row.mark === "fixed"));
  return { rows, opening, closing, out, in: into, check: why.length ? "bad" : sure ? "ok" : "unknown", why };
}
