import { LANG } from "../i18n";
import { fold, formatOf, isBlank, isDate, isStyled, moment, serial, show, type Cell } from "./cell";
import { CURP, DATE, EMAIL, monthOf, RFC, toNumber, WORDY, type Kind } from "./kind";

/** What happens to every column of each kind. */
export interface Fixes {
  /** Extra spaces and broken letters, everywhere. */
  spaces: boolean;
  names: "title" | "upper" | "keep";
  phones: "spaced" | "plain" | "world" | "keep";
  country: string;
  emails: boolean;
  dates: "dmy" | "ymd" | "mdy" | "keep";
  numbers: boolean;
  codes: boolean;
}
/** What the rest of the column says about one cell. */
export interface Manner {
  /** Day first in written dates such as 03/04/2024. */
  dayFirst: boolean;
  comma: boolean;
}
export interface Fixed {
  cell: Cell;
  /** Someone has to look at it. */
  doubt?: Doubt;
}
export type Doubt = "phone" | "phones" | "email" | "date" | "number" | "code" | "zip" | "digits";

/* ---------- text ---------- */
const CP1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
/** «JosÃ©» was saved in one alphabet and opened in another. */
export function mend(text: string): string {
  if (!/[ÃÂâ][\u0080-\u00bf\u20ac\u201a-\u203a\u0152-\u0192\u02c6\u02dc\u2122]/.test(text)) return text;
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    const special = CP1252.indexOf(text[at]);
    if (code > 255 && special < 0) return text;
    bytes[at] = special >= 0 ? 128 + special : code;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return text;
  }
}
export const tidy = (text: string): string =>
  mend(text)
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, (mark) => (mark === "\u200d" && /\p{Extended_Pictographic}/u.test(text) ? mark : ""))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();

/* ---------- names ---------- */
// In Italy the «De» and «Di» of a surname are written with a capital.
const SMALL = new Set(LANG === "it" ? [] : "de del la las los y e da das do dos di du van von der den zu".split(" "));
const LOUD = /^(ii|iii|iv|vi|vii|viii|ix|sa|cv|sapi|sab|rl|sc|ac|spr|llc|inc|sarl|sas|sasu|eurl|ag|kg|srl|spa|s\.a\.?|c\.v\.?|r\.l\.?|s\.c\.?|a\.c\.?|s\. ?de|s\.a\.p\.i\.?)$/;
const raise = (word: string) => word.replace(/^(\P{L}*)(\p{L})/u, (_, before: string, letter: string) => before + letter.toUpperCase());
export function nameCase(text: string): string {
  const quiet = text === text.toLowerCase();
  const loud = text === text.toUpperCase();
  return text
    .split(" ")
    .map((word, at) => {
      // Someone who wrote capitals and small letters knew what they wanted: «McDonald», «DeLeón».
      if (!quiet && !loud && word !== word.toLowerCase()) return word;
      const low = word.toLowerCase();
      if (at && SMALL.has(low)) return low;
      if (LOUD.test(low.replace(/,$/, "")) && (loud || quiet)) return low.toUpperCase();
      return low
        .split("-")
        .map((part) => raise(part).replace(/^(O['’]|Mc)(\p{L})/u, (_, start: string, letter: string) => start + letter.toUpperCase()))
        .join("-");
    })
    .join(" ");
}

/* ---------- phones ---------- */
interface Country {
  code: string;
  /** Digits of a whole number, without the country. */
  length: number[];
  /** What people dial before a number of their own country, and never from abroad. */
  trunk?: string;
  /** How people write it. */
  groups: (digits: string) => number[];
  /** What people dial before it, from the longest to the shortest. */
  before?: RegExp;
}
export const COUNTRIES: Record<string, Country> = {
  // Before 2019 cell phones were dialed with 044 or 045, and from abroad with a 1 after 52.
  MX: { code: "52", length: [10], groups: (digits) => (/^(55|56|33|81)/.test(digits) ? [2, 4, 4] : [3, 3, 4]), before: /^(?:00521?|521?01|521|52|044|045|01|1)(?=\d{10}$)/ },
  US: { code: "1", length: [10], groups: () => [3, 3, 4], before: /^(?:001|011|1)(?=\d{10}$)/ },
  ES: { code: "34", length: [9], groups: () => [3, 3, 3], before: /^(?:0034|34)(?=\d{9}$)/ },
  CO: { code: "57", length: [10], groups: () => [3, 3, 4], before: /^(?:0057|57)(?=\d{10}$)/ },
  CL: { code: "56", length: [9], groups: () => [1, 4, 4], before: /^(?:0056|56)(?=\d{9}$)/ },
  PE: { code: "51", length: [9], groups: () => [3, 3, 3], before: /^(?:0051|51)(?=\d{9}$)/ },
  GT: { code: "502", length: [8], groups: () => [4, 4], before: /^(?:00502|502)(?=\d{8}$)/ },
  CR: { code: "506", length: [8], groups: () => [4, 4], before: /^(?:00506|506)(?=\d{8}$)/ },
  EC: { code: "593", length: [9], groups: () => [2, 3, 4], before: /^(?:00593|593|0)0?(?=\d{9}$)/ },
  // Every number has two digits of area; since 2016 cell phones have nine more.
  BR: { code: "55", length: [10, 11], groups: (digits) => (digits.length === 11 ? [2, 5, 4] : [2, 4, 4]), before: /^(?:0055|55|0)(?=\d{10,11}$)/ },
  PT: { code: "351", length: [9], groups: () => [3, 3, 3], before: /^(?:00351|351)(?=\d{9}$)/ },
  FR: { code: "33", trunk: "0", length: [9], groups: (digits) => (digits.length === 10 ? [2, 2, 2, 2, 2] : [1, 2, 2, 2, 2]), before: /^(?:0033|33|0)0?(?=\d{9}$)/ },
  DE: { code: "49", trunk: "0", length: [6, 7, 8, 9, 10, 11], groups: areaDE, before: /^(?:0049|49(?=\d{9})|0)0?(?=\d{6,11}$)/ },
  // The first zero of an Italian landline is part of the number.
  IT: { code: "39", length: [8, 9, 10, 11], groups: (digits) => (digits[0] === "3" ? [3, 3, 4] : /^0[26]/.test(digits) ? [2, digits.length - 2] : [3, digits.length - 3]), before: /^(?:0039|39)(?=(?:3\d{8,9}|0\d{5,10})$)/ },
};
/** Area codes in Germany have two to five digits. The long ones are not told apart, and go with four. */
function areaDE(digits: string): number[] {
  const zero = digits[0] === "0" ? 1 : 0;
  const bare = digits.slice(zero);
  const area = /^(30|40|69|89)/.test(bare) ? 2 : /^(1[5-7]|\d\d1|20[2389]|21[24]|228|234|345|3[5-9]5|395|906)/.test(bare) ? 3 : 4;
  return [area + zero, bare.length - area];
}
export interface Phone {
  digits: string;
  /** The country it says it is from, when it is not the one of the list. */
  abroad: string;
  extension: string;
}
/** One phone taken apart, or null if it does not have the digits it should. */
export function readPhone(text: string, country: string): Phone | null {
  const place = COUNTRIES[country];
  if (!place) return null;
  const [, main, extension = ""] = /^(.*?)(?:[\s,;(]*(?:ext(?:ensi[oó]n)?|x)\.?\s*:?\s*(\d{1,6})\)?)?\s*$/is.exec(text)!;
  const whole = main.replace(/\D/g, "");
  const digits = place.before ? whole.replace(place.before, "") : whole;
  const plus = /^[^\d]*\+/.test(main) || /^00[1-9]/.test(whole);
  if (plus && !whole.replace(/^00/, "").startsWith(place.code)) return whole.length >= 9 && whole.length <= 15 ? { digits: whole.replace(/^00/, ""), abroad: "+", extension } : null;
  return place.length.includes(digits.length) && !/^(\d)\1+$/.test(digits) ? { digits, abroad: "", extension } : null;
}
export function writePhone({ digits, abroad, extension }: Phone, country: string, way: Fixes["phones"]): string {
  const place = COUNTRIES[country];
  const end = extension ? ` ext. ${extension}` : "";
  if (abroad) return `+${digits}${end}`;
  const whole = way === "world" ? digits : (place.trunk ?? "") + digits;
  if (way === "plain") return whole + end;
  let at = 0;
  const parts = place.groups(whole).map((size) => whole.slice(at, (at += size)));
  return `${way === "world" ? `+${place.code} ` : ""}${parts.join(" ")}${end}`;
}

/* ---------- email ---------- */
const PROVIDERS: [pattern: RegExp, right: string][] = [
  [/^(gmail|gmial|gmai|gmal|gamil|gmaill|gnail|gmil|gemail|gimail|gmaul|gmsil|gmali|g mail)$/, "gmail"],
  [/^(hotmail|hotmial|hotmal|hotmai|homail|hotmil|hotmaill|hotmali|htmail|hormail|hotnail|hoitmail|otmail)$/, "hotmail"],
  [/^(outlook|outlok|outloo|outlock|outllok|outook|oulook)$/, "outlook"],
  [/^(yahoo|yaho|yhoo|yahooo|yaoo|yhaoo)$/, "yahoo"],
  [/^(icloud|iclud|icoud|iclod|icloude)$/, "icloud"],
];
export function mendEmail(text: string): string {
  let mail = text.trim().replace(/^mailto:/i, "");
  mail = /<([^<>@\s]+@[^<>\s]+)>/.exec(mail)?.[1] ?? mail;
  mail = mail.toLowerCase().replace(/\s*(@)\s*/g, "$1").replace(/^[<("'\s]+|[>)"'\s.,;:]+$/g, "");
  if (/\s/.test(mail) && EMAIL.test(mail.replace(/\s+/g, "")) && mail.split(/\s+/).length === 2 && !/@.*\s+\S*@/.test(mail) && !/\.\p{L}{2,}\s/u.test(mail)) mail = mail.replace(/\s+/g, "");
  const [user, host, ...rest] = mail.split("@");
  if (!host || rest.length) return mail;
  let place = host.replace(/,/g, ".").replace(/\.{2,}/g, ".").replace(/\.(con|cpm|vom|xom|ocm|cmo|comm|coom)$/, ".com");
  const [first, ...end] = place.split(".");
  const known = PROVIDERS.find(([pattern]) => pattern.test(first));
  if (known) {
    const tail = end.join(".");
    // Gmail and iCloud only exist as .com; the others also have countries.
    const broken = !tail || /^(co|cm|om|c|com\.com)$/.test(tail);
    place = `${known[1]}.${broken || /^(gmail|icloud)$/.test(known[1]) ? "com" : tail}`;
  }
  return `${user}@${place}`;
}

/* ---------- dates ---------- */
export function toDate(text: string, dayFirst: boolean): Cell {
  const words = text.trim();
  const wordy = WORDY.exec(words);
  let year: number;
  let month: number;
  let day: number;
  let part = 0;
  if (wordy) {
    day = Number(wordy[1] ?? wordy[5]);
    month = monthOf(wordy[2] ?? wordy[4]);
    year = Number(wordy[3] ?? wordy[6]);
  } else {
    const found = DATE.exec(words);
    if (!found) return null;
    const [a, b, c] = [found[1], found[2], found[3]].map(Number);
    if (found[1].length > 2) [year, month, day] = [a, b, c];
    else {
      if (found[3].length === 3) return null;
      year = c;
      [day, month] = (dayFirst || a > 12) && b <= 12 ? [a, b] : [b, a];
    }
    let hour = Number(found[4] ?? 0);
    if (found[7]) hour = (hour % 12) + (/p/i.test(found[7]) ? 12 : 0);
    part = (hour * 3600 + Number(found[5] ?? 0) * 60 + Number(found[6] ?? 0)) / 86_400;
  }
  if (year < 100) year += year > (new Date().getFullYear() % 100) + 10 ? 1900 : 2000;
  const n = serial(year, month, day);
  const back = moment(n);
  // The 31st of February does not exist.
  if (year < 1900 || year > 2200 || part >= 1 || back.month !== month || back.day !== day) return null;
  return { n: n + part, f: part ? "dd/mm/yyyy hh:mm" : "dd/mm/yyyy" };
}
/** Which goes first in this column. A day over 12 settles it. */
export function dayFirst(cells: Cell[]): boolean {
  let days = 0;
  let months = 0;
  for (const cell of cells) {
    const found = typeof cell === "string" && DATE.exec(cell.trim());
    if (!found || found[1].length > 2) continue;
    if (Number(found[1]) > 12) days++;
    if (Number(found[2]) > 12) months++;
  }
  return days === months ? LANG !== "en" : days > months;
}
const ORDER = { dmy: "dd/mm/yyyy", ymd: "yyyy-mm-dd", mdy: "mm/dd/yyyy" } as const;

/* ---------- codes ---------- */
const LETTERS = "0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";
/** The last digit of a CURP comes from the other seventeen. */
export function goodCurp(code: string): boolean {
  if (!CURP.test(code)) return false;
  let sum = 0;
  for (let at = 0; at < 17; at++) sum += LETTERS.indexOf(code[at]) * (18 - at);
  return (10 - (sum % 10)) % 10 === Number(code[17]);
}

/** One cell as its column should have it. */
export function fix(cell: Cell, kind: Kind, fixes: Fixes, { dayFirst: first, comma }: Manner): Fixed {
  if (cell === null) return { cell };
  if (typeof cell === "string") {
    if (fixes.spaces) cell = tidy(cell);
    if (!cell.trim()) return { cell: fixes.spaces ? null : cell };
  }
  if (kind === "phone" && fixes.phones !== "keep") {
    const text = show(cell);
    // Excel turned a long number into 3.31E+09 before it was saved.
    if (/^\d[.,]\d+E\+\d+$/i.test(text)) return { cell, doubt: "digits" };
    const phone = readPhone(text, fixes.country);
    if (phone) return { cell: writePhone(phone, fixes.country, fixes.phones) };
    if (NOTHING.test(fold(text))) return { cell };
    const parts = text.split(/\s*(?:[/,;|\n]|\by\b|\bo\b)\s*/i).filter(Boolean);
    const several = parts.length > 1 ? parts.map((part) => readPhone(part, fixes.country)) : [];
    if (several.length && several.every((one) => one)) return { cell: several.map((one) => writePhone(one!, fixes.country, fixes.phones)).join(" / "), doubt: "phones" };
    return { cell, doubt: "phone" };
  }
  if (typeof cell === "string") {
    if (kind === "name" && fixes.names !== "keep") return { cell: fixes.names === "upper" ? cell.toUpperCase() : nameCase(cell) };
    if (kind === "email" && fixes.emails) {
      const mail = mendEmail(cell);
      return EMAIL.test(mail) ? { cell: mail } : { cell, doubt: NOTHING.test(fold(cell)) ? undefined : "email" };
    }
    if (kind === "date" && fixes.dates !== "keep") {
      const date = toDate(cell, first);
      if (!date) return { cell, doubt: NOTHING.test(fold(cell)) ? undefined : "date" };
      cell = date;
    } else if (kind === "number" && fixes.numbers) {
      const number = /^0\d/.test(cell) ? null : toNumber(cell, comma);
      return number === null ? { cell, doubt: NOTHING.test(fold(cell)) ? undefined : "number" } : { cell: number };
    } else if (kind === "code" && fixes.codes) {
      const code = cell.toUpperCase().replace(/[\s.-]/g, "");
      const good = code.length === 18 ? goodCurp(code) : RFC.test(code);
      return good ? { cell: code } : { cell: cell.toUpperCase(), doubt: NOTHING.test(fold(cell)) ? undefined : "code" };
    }
  }
  if (kind === "date" && fixes.dates !== "keep" && isDate(cell) && formatOf(cell.f).day) return { cell: { n: cell.n, f: ORDER[fixes.dates] + (cell.n % 1 && formatOf(cell.f).time ? " hh:mm" : "") } };
  if (kind === "zip" && fixes.codes && fixes.country !== "PE") {
    const text = show(cell);
    // Excel eats the zero of 01000.
    if (/^\d{4}$/.test(text) && FIVE.test(fixes.country)) return { cell: `0${text}` };
    if (fixes.country === "BR" && /^\d{7,8}$/.test(text)) return { cell: text.padStart(8, "0").replace(/^\d{5}/, "$&-") };
    if (/^\d+$/.test(text)) return { cell: text, doubt: FIVE.test(fixes.country) && text.length !== 5 ? "zip" : undefined };
  }
  return { cell };
}

/** Countries whose postal codes have five digits, some with a zero first. */
const FIVE = /^(MX|US|ES|FR|DE|IT)$/;
/** Ways to say that there is nothing. */
export const NOTHING = /^(n\/?[ad]|n\.a\.|-+|\.+|s\/?[ndt]|x+|0+|ningun[oa]?|no|null|none|pendiente|nao( tem)?|nenhum|sem (telefone|e ?mail)|aucune?|neant|non|keine?|nein|nessuno|(no|sin) (tiene|hay|aplica|telefono|tel|correo|mail|email|dato|datos))$/;
/** What two cells share when they say the same, or "" when they say nothing. */
export function keyOf(cell: Cell, kind: Kind, country: string): string {
  if (isBlank(cell)) return "";
  if (isStyled(cell) || typeof cell === "number") {
    if (kind !== "phone") return isDate(cell) ? `d${Math.round(cell.n * 1440)}` : show(cell);
  }
  const text = fold(show(cell)).replace(/\s+/g, " ").trim();
  if (NOTHING.test(text) && kind !== "number") return "";
  if (kind === "phone") {
    const phone = readPhone(text, country);
    return phone ? (phone.abroad ? `+${phone.digits}` : phone.digits) : text.replace(/[^\p{L}\p{N}]/gu, "");
  }
  if (kind === "name") return text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (kind === "code") return text.replace(/[\s.-]/g, "");
  return text;
}
