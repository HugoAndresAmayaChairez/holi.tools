import { isEmail, newId, webOf, whole, type DocLang } from "./resume";
/** Quotes, receipts and sales notes: what the person writes, the sums and what the design reads. */
export type SaleKind = "quote" | "receipt" | "note";
export type SalePaper = "us-letter" | "half-letter" | "a4";
export type Currency = "MXN" | "USD" | "EUR" | "COP" | "ARS" | "CLP" | "PEN" | "GTQ";
export type Tax = "none" | "add" | "in";
export const SALE_DESIGNS = ["claro", "clasico", "bloque"] as const;

export interface Side {
  name: string;
  tax: string;
  phone: string;
  email: string;
  address: string;
  web: string;
}
export interface Item {
  id: string;
  text: string;
  amount: string;
  unit: string;
  price: string;
}
export interface Sale {
  id: string;
  kind: SaleKind;
  label: string;
  at: number;
  lang: DocLang;
  from: Side;
  to: Side;
  folio: string;
  /** Days as YYYY-MM-DD. */
  date: string;
  until: string;
  items: Item[];
  /** Only receipts: what was paid, for what and how. */
  paid: string;
  concept: string;
  method: string;
  discount: string;
  tax: Tax;
  rate: string;
  currency: Currency;
  notes: string;
  bank: string;
  sign: boolean;
  look: { design: (typeof SALE_DESIGNS)[number]; color: string; paper: SalePaper; size: number };
  logo?: Blob;
}
const side = (): Side => ({ name: "", tax: "", phone: "", email: "", address: "", web: "" });
export const newItem = (some: Partial<Item> = {}): Item => ({ id: newId(), text: "", amount: "1", unit: "", price: "", ...some });
export const newSale = (kind: SaleKind, lang: DocLang, date: string, some: Partial<Sale> = {}): Sale => ({
  id: newId(), kind, label: "", at: Date.now(), lang, from: side(), to: side(), folio: "1", date, until: "",
  items: [newItem()], paid: "", concept: "", method: "", discount: "", tax: "none", rate: "16", currency: "MXN", notes: "", bank: "",
  sign: kind === "receipt", look: { design: "claro", color: "#4b3fd0", paper: kind === "quote" ? "us-letter" : "half-letter", size: 10 }, ...some,
});
/** The next number in the same style: A-009 becomes A-010. */
export const nextFolio = (folio: string): string =>
  folio.replace(/(\d+)(?!.*\d)/, (digits) => (BigInt(digits) + 1n).toString().padStart(digits.length, "0"));

/** A number as people type it: 1,250.50, 1250.5 or $1 250. Null when it is not one. */
export function numberOf(text: string): number | null {
  const clean = text.replace(/[\s$€]/g, "").replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
  return /^\d+(\.\d*)?$|^\.\d+$/.test(clean) ? Number(clean) : null;
}
export const cents = (text: string): number => Math.round((numberOf(text) ?? 0) * 100 + 1e-7);
export interface Sums {
  lines: number[];
  gross: number;
  discount: number;
  /** Before tax. */
  net: number;
  tax: number;
  total: number;
}
/** Everything in cents, so what is printed always adds up. */
export function sumsOf(sale: Sale): Sums {
  const rate = Math.min(100, numberOf(sale.rate) ?? 0) / 100;
  const lines = sale.kind === "receipt" ? [] : sale.items.map((item) => Math.round((numberOf(item.amount) ?? 0) * cents(item.price) + 1e-7));
  const gross = sale.kind === "receipt" ? cents(sale.paid) : lines.reduce((sum, line) => sum + line, 0);
  const discount = sale.kind === "receipt" ? 0 : Math.round((gross * Math.min(100, numberOf(sale.discount) ?? 0)) / 100);
  const after = gross - discount;
  if (sale.tax === "add" && sale.kind !== "receipt") {
    const tax = Math.round(after * rate);
    return { lines, gross, discount, net: after, tax, total: after + tax };
  }
  const net = sale.tax === "none" ? after : Math.round(after / (1 + rate));
  return { lines, gross, discount, net, tax: after - net, total: after };
}

const ONES = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve".split(" ");
const TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];
/** Spanish words before a masculine noun: veintiún pesos, not veintiuno. */
function spanish(value: number): string {
  if (value >= 1e6) {
    const millions = Math.floor(value / 1e6);
    return [millions === 1 ? "un millón" : `${spanish(millions)} millones`, value % 1e6 ? spanish(value % 1e6) : ""].filter(Boolean).join(" ");
  }
  if (value >= 1000) {
    const thousands = Math.floor(value / 1000);
    return [thousands === 1 ? "mil" : `${spanish(thousands)} mil`, value % 1000 ? spanish(value % 1000) : ""].filter(Boolean).join(" ");
  }
  if (value === 100) return "cien";
  if (value > 100) return [HUNDREDS[Math.floor(value / 100)], value % 100 ? spanish(value % 100) : ""].filter(Boolean).join(" ");
  if (value === 1) return "un";
  if (value === 21) return "veintiún";
  if (value < 30) return ONES[value];
  return TENS[Math.floor(value / 10)] + (value % 10 ? ` y ${spanish(value % 10)}` : "");
}
const EN_ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function english(value: number): string {
  for (const [size, name] of [[1e9, "billion"], [1e6, "million"], [1000, "thousand"], [100, "hundred"]] as const)
    if (value >= size) return `${english(Math.floor(value / size))} ${name}${value % size ? ` ${english(value % size)}` : ""}`;
  if (value < 20) return EN_ONES[value];
  return EN_TENS[Math.floor(value / 10)] + (value % 10 ? `-${EN_ONES[value % 10]}` : "");
}
const MONEY: Record<Currency, { es: [string, string]; en: [string, string]; tail?: string }> = {
  MXN: { es: ["peso", "pesos"], en: ["Mexican peso", "Mexican pesos"], tail: "M.N." },
  USD: { es: ["dólar", "dólares"], en: ["dollar", "dollars"], tail: "USD" },
  EUR: { es: ["euro", "euros"], en: ["euro", "euros"] },
  COP: { es: ["peso colombiano", "pesos colombianos"], en: ["Colombian peso", "Colombian pesos"] },
  ARS: { es: ["peso argentino", "pesos argentinos"], en: ["Argentine peso", "Argentine pesos"] },
  CLP: { es: ["peso chileno", "pesos chilenos"], en: ["Chilean peso", "Chilean pesos"] },
  PEN: { es: ["sol", "soles"], en: ["sol", "soles"] },
  GTQ: { es: ["quetzal", "quetzales"], en: ["quetzal", "quetzales"] },
};
export const CURRENCIES = Object.keys(MONEY) as Currency[];
/** Mil doscientos cincuenta pesos 50/100 M.N. */
export function inWords(total: number, currency: Currency, lang: DocLang): string {
  const whole = Math.floor(total / 100);
  if (whole >= 1e12) return "";
  const { [lang]: names, tail } = MONEY[currency];
  const words = lang === "es" ? spanish(whole) : english(whole);
  const of = lang === "es" && whole >= 1e6 && whole % 1e6 === 0 ? "de " : "";
  const text = `${words} ${of}${names[whole === 1 ? 0 : 1]} ${String(total % 100).padStart(2, "0")}/100${tail && (lang === "es" || tail !== "M.N.") ? ` ${tail}` : ""}`;
  return text[0].toUpperCase() + text.slice(1);
}
export const moneyOf = (value: number, sale: Pick<Sale, "currency" | "lang">): string => {
  const none = sale.currency === "CLP" && value % 100 === 0;
  const number = (value / 100).toLocaleString("en-US", { minimumFractionDigits: none ? 0 : 2, maximumFractionDigits: 2 });
  return `${{ EUR: "€", PEN: "S/ ", GTQ: "Q " }[sale.currency as string] ?? "$"}${number}`;
};
const dayOf = (day: string, lang: DocLang) => {
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(at.getTime()) ? "" : new Intl.DateTimeFormat(lang === "es" ? "es-MX" : "en-US", { dateStyle: "long", timeZone: "UTC" }).format(at);
};
const WORDS = {
  es: { quote: "Cotización", receipt: "Recibo", note: "Nota de venta", folio: "Folio", date: "Fecha", until: "Válida hasta", to: "Para", client: "Cliente", item: "Concepto", amount: "Cant.", price: "Precio", line: "Importe", gross: "Suma", discount: "Descuento", net: "Subtotal", tax: "IVA", total: "Total", included: "IVA incluido", notes: "Notas", bank: "Datos para el pago", got: "Recibí de", sum: "la cantidad de", for: "por concepto de", method: "Forma de pago", sign: "Firma de quien recibe", accept: "Acepto", receive: "Recibí conforme" },
  en: { quote: "Quote", receipt: "Receipt", note: "Sales note", folio: "No.", date: "Date", until: "Valid until", to: "For", client: "Customer", item: "Description", amount: "Qty", price: "Price", line: "Amount", gross: "Sum", discount: "Discount", net: "Subtotal", tax: "Tax", total: "Total", included: "Tax included", notes: "Notes", bank: "Payment details", got: "Received from", sum: "the amount of", for: "for", method: "Payment method", sign: "Signature of recipient", accept: "Accepted", receive: "Received by" },
};
const paragraphs = (text: string) => text.split(/\r?\n/).map((line) => whole(line.trim())).filter(Boolean);
const people = (one: Side) => ({
  name: one.name.trim(),
  lines: [
    { text: one.tax.trim(), url: "", at: "tax" },
    ...paragraphs(one.address).map((text) => ({ text, url: "", at: "address" })),
    { text: one.phone.trim(), url: "", at: "phone" },
    { text: one.email.trim(), url: isEmail(one.email) ? `mailto:${one.email.trim()}` : "", at: "email" },
    { text: one.web.trim(), url: webOf(one.web), at: "web" },
  ].filter((line) => line.text),
});
const written = (item: Item) => !!(item.text.trim() || item.price.trim());
export const isBlankSale = (sale: Sale): boolean =>
  ![...Object.values(sale.from), ...Object.values(sale.to), sale.paid, sale.concept, sale.notes, sale.bank].some((text) => text.trim()) && !sale.items.some(written) && !sale.logo;

export function cookSale(sale: Sale, preview: boolean) {
  const words = WORDS[sale.lang];
  const sums = sumsOf(sale);
  const money = (value: number) => moneyOf(value, sale);
  const rate = numberOf(sale.rate) ?? 0;
  const rows: { name: string; value: string }[] = [];
  if (sums.discount) rows.push({ name: words.gross, value: money(sums.gross) }, { name: `${words.discount} ${numberOf(sale.discount)}\u00a0%`, value: `– ${money(sums.discount)}` });
  if (sale.tax !== "none") rows.push({ name: words.net, value: money(sums.net) }, { name: `${words.tax} ${rate}\u00a0%`, value: money(sums.tax) });
  return {
    preview, lang: sale.lang, kind: sale.kind, words, color: sale.look.color, size: sale.look.size, paper: sale.look.paper, design: sale.look.design, logo: !!sale.logo,
    title: words[sale.kind], folio: sale.folio.trim(), date: dayOf(sale.date, sale.lang), until: sale.kind === "quote" ? dayOf(sale.until, sale.lang) : "",
    from: people(sale.from), to: people(sale.to),
    items: sale.kind === "receipt" ? [] : sale.items.flatMap((item, at) => written(item)
      ? [{ at: `i-${item.id}`, text: paragraphs(item.text), amount: [item.amount.trim(), item.unit.trim()].filter(Boolean).join(" "), price: money(cents(item.price)), line: money(sums.lines[at]) }]
      : []),
    rows, total: money(sums.total), currency: sale.currency, inwords: sums.total ? inWords(sums.total, sale.currency, sale.lang) : "",
    concept: paragraphs(sale.concept).join(" "), method: sale.method.trim(), notes: paragraphs(sale.notes), bank: paragraphs(sale.bank), sign: sale.sign,
  };
}
export type CookedSale = ReturnType<typeof cookSale>;

export function sampleSale(kind: SaleKind, lang: DocLang, date: string): Partial<Sale> {
  const es = lang === "es";
  const until = new Date(Date.parse(`${date}T00:00:00Z`) + 15 * 86_400_000).toISOString().slice(0, 10);
  return {
    from: { name: es ? "Taller Jacaranda" : "Jacaranda Workshop", tax: "", phone: "33 5555 0178", email: "hola@jacaranda.ejemplo", address: "Av. Hidalgo 245, Guadalajara", web: "" },
    to: { name: "Café Mirasol", tax: "", phone: "", email: "", address: es ? "Atención: Daniel Fuentes" : "Attention: Daniel Fuentes", web: "" },
    folio: "0042", date, until,
    items: es
      ? [newItem({ text: "Mesa de encino para cuatro personas\nAcabado mate, 120 × 80 cm", amount: "3", price: "4,850" }), newItem({ text: "Silla tapizada en lino", amount: "12", price: "1,290" }), newItem({ text: "Entrega y armado", amount: "1", price: "1,500" })]
      : [newItem({ text: "Oak table for four\nMatte finish, 120 × 80 cm", amount: "3", price: "4,850" }), newItem({ text: "Linen chair", amount: "12", price: "1,290" }), newItem({ text: "Delivery and assembly", amount: "1", price: "1,500" })],
    tax: kind === "receipt" ? "none" : "add",
    paid: "8,500", concept: es ? "Anticipo del 50 % por la fabricación de tres mesas de encino" : "50% deposit for three oak tables", method: kind === "quote" ? "" : es ? "Transferencia" : "Bank transfer",
    notes: kind === "quote" ? (es ? "Entrega en 20 días hábiles a partir del anticipo del 50 %." : "Delivery in 20 business days after a 50% deposit.") : "",
  };
}

export const SALE_FONTS: Record<Sale["look"]["design"], string[]> = { claro: ["onest"], clasico: ["garamond"], bloque: ["bricolage", "figtree"] };

/** The next document of someone who already made one: same business, look and terms, new number. */
export function following(kind: SaleKind, before: Sale | undefined, lang: DocLang, date: string): Sale {
  const fresh = newSale(kind, lang, date);
  if (!before) return fresh;
  const { from, logo, look, currency, tax, rate, bank, folio, notes } = structuredClone(before);
  const same = before.kind === kind;
  return { ...fresh, lang: before.lang, from, logo, currency, tax: kind === "receipt" && tax === "add" ? "in" : tax, rate, bank, folio: same ? nextFolio(folio) : "1", notes: same ? notes : "", look: { ...look, paper: same ? look.paper : fresh.look.paper } };
}
/** A quote that was accepted becomes a sales note or a receipt with what it already says. */
export function turnInto(kind: SaleKind, sale: Sale, folio: string, date: string): Sale {
  const copy = structuredClone(sale);
  const total = sumsOf(sale).total;
  return {
    ...newSale(kind, sale.lang, date), from: copy.from, to: copy.to, items: copy.items, logo: copy.logo, currency: copy.currency, rate: copy.rate, discount: copy.discount, bank: copy.bank,
    folio, look: { ...copy.look, paper: "half-letter" }, tax: kind === "receipt" && copy.tax === "add" ? "in" : copy.tax,
    ...(kind === "receipt" && {
      paid: (total / 100).toLocaleString("en-US", { minimumFractionDigits: 2 }),
      concept: `${WORDS[sale.lang][sale.kind]} ${sale.folio}`.trim(),
    }),
  };
}
export type SaleHint = "from" | "to" | "price" | "number" | "paid" | "concept" | "folio" | "letters";
export function reviewSale(sale: Sale): { hint: SaleHint; at: string; about?: string }[] {
  const found: { hint: SaleHint; at: string; about?: string }[] = [];
  if (!sale.from.name.trim()) found.push({ hint: "from", at: "from-name" });
  if (!sale.to.name.trim()) found.push({ hint: "to", at: "to-name" });
  if (!sale.folio.trim()) found.push({ hint: "folio", at: "folio" });
  if (sale.kind === "receipt") {
    if (!cents(sale.paid)) found.push({ hint: "paid", at: "paid" });
    if (!sale.concept.trim()) found.push({ hint: "concept", at: "concept" });
  } else {
    if (!sale.items.some(written)) found.push({ hint: "price", at: "items" });
    for (const item of sale.items.filter(written)) {
      const at = `i-${item.id}`;
      const bad = [item.amount, item.price].find((text) => text.trim() && numberOf(text) === null);
      if (bad) found.push({ hint: "number", at, about: bad.trim() });
      else if (!item.price.trim() || !item.amount.trim()) found.push({ hint: "price", at, about: item.text.split("\n")[0].trim() });
    }
  }
  const strange = [...new Set(JSON.stringify([sale.from, sale.to, sale.items, sale.concept, sale.notes, sale.bank, sale.method]).match(/[^\u0000-\u024f\u02bb-\u02dd\u0300-\u0328\u1e00-\u1eff\u2000-\u209f\u20a0-\u20bf\u2113\u2116\u2122\u2190-\u2193\u2212\u2215\u2022\u25cf]/gu) ?? [])];
  if (strange.length) found.push({ hint: "letters", at: "", about: strange.slice(0, 6).join(" ") });
  return found;
}
export function readSale(found: unknown, shape: <T>(model: T, from: unknown) => T): Sale | null {
  if (!found || typeof found !== "object") return null;
  const from = found as Partial<Sale>;
  if (!from.kind || !["quote", "receipt", "note"].includes(from.kind)) return null;
  const made = shape({ ...newSale(from.kind, "es", "2026-01-01"), items: [] as Item[] }, from);
  made.id = newId();
  made.items = (Array.isArray(from.items) ? from.items : []).slice(0, 500).map((item) => ({ ...shape(newItem(), item), id: newId() }));
  if (!made.items.length) made.items = [newItem()];
  if (!["es", "en"].includes(made.lang)) made.lang = "es";
  if (!CURRENCIES.includes(made.currency)) made.currency = "MXN";
  if (!["none", "add", "in"].includes(made.tax)) made.tax = "none";
  if (!SALE_DESIGNS.includes(made.look.design)) made.look.design = "claro";
  if (!["us-letter", "half-letter", "a4"].includes(made.look.paper)) made.look.paper = "us-letter";
  if (!/^#[\da-f]{6}$/i.test(made.look.color)) made.look.color = "#4b3fd0";
  made.look.size = Math.min(13, Math.max(8, made.look.size));
  if (from.logo instanceof Blob) made.logo = from.logo;
  return made;
}
