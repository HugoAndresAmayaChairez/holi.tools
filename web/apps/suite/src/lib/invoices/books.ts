import type { Invoice, Kind, Tax } from "./cfdi";

/** What someone should look at. `values` fill the sentence in `notices.ts`. */
export type NoticeId =
  | "repeated" | "unstamped" | "sum" | "rate" | "replaced" | "replacedValid" | "cash" | "pueOpen" | "ppdForm"
  | "noEffect" | "payMissing" | "payGap" | "payNoInvoice" | "creditMany" | "stranger" | "cancelledPaid" | "unknownStatus";
export interface Notice {
  id: NoticeId;
  values: string[];
}
export type Side = "out" | "in" | "none";
/** An invoice inside a pile of them: who it belongs to, whether it counts and what is still owed. */
export interface Entry {
  id: number;
  file: string;
  invoice: Invoice;
  side: Side;
  /** Cancelled and replaced ones stay out of every sum. */
  state: "on" | "cancelled" | "replaced";
  cancelled: string;
  /** What the SAT's list says, when there is one. */
  status: "" | "valid" | "cancelled";
  /** In its own currency. Only for invoices paid later. */
  owed: number | null;
  paid: number;
  credited: number;
  notices: Notice[];
}
export type Status = Map<string, { valid: boolean; cancelled: string }>;

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
/** Cents of pesos, or null when the file does not give the exchange rate. */
export const pesos = (amount: number, rate: number): number | null => (rate ? Math.round(amount * rate) : null);
/** Credit notes take away. */
export const sign = (kind: Kind): number => (kind === "E" ? -1 : 1);
export const monthOf = (date: string): string => date.slice(0, 7);

/** RFCs that stand for anyone: the public and people abroad. */
const ANYONE = new Set(["XAXX010101000", "XEXX010101000", ""]);
export interface Person {
  rfc: string;
  name: string;
  count: number;
}
/** The people in a pile, the one it is probably about first. */
export function peopleOf(invoices: Invoice[]): Person[] {
  const found = new Map<string, Person>();
  for (const { from, to } of invoices) {
    for (const one of from.rfc === to.rfc ? [from] : [from, to]) {
      if (ANYONE.has(one.rfc)) continue;
      const person = found.get(one.rfc) ?? { ...one, count: 0 };
      person.count++;
      person.name ||= one.name;
      found.set(one.rfc, person);
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}

/** Tax totals of one kind, in cents of the invoice's currency. */
export function taxSum(invoice: Pick<Invoice, "taxes">, tax: string, held: boolean): number {
  return sum(invoice.taxes.filter((one) => one.tax === tax && one.held === held && !one.exempt).map((one) => one.amount));
}
const near = (rate: number, other: number) => Math.abs(rate - other) < 0.00001;
export function vat(taxes: Tax[], rate: number | "exempt"): { base: number; amount: number } {
  const found = taxes.filter((one) => one.tax === "IVA" && !one.held && (rate === "exempt" ? one.exempt : !one.exempt && near(one.rate, rate)));
  return { base: sum(found.map((one) => one.base)), amount: sum(found.map((one) => one.amount)) };
}

export interface Source {
  id: number;
  file: string;
  invoice: Invoice;
}
/** Sorts a pile of invoices for one RFC: repeated ones go away, payments find their invoice and problems come up. */
export function arrange(sources: Source[], me: string, status: Status = new Map()): { entries: Entry[]; repeated: Source[] } {
  const seen = new Map<string, Entry>();
  const entries: Entry[] = [];
  const repeated: Source[] = [];
  for (const source of sources) {
    const { invoice } = source;
    if (invoice.uuid && seen.has(invoice.uuid)) {
      repeated.push(source);
      continue;
    }
    const known = status.get(invoice.uuid);
    const entry: Entry = {
      ...source,
      side: invoice.from.rfc === me ? "out" : invoice.to.rfc === me ? "in" : "none",
      state: known && !known.valid ? "cancelled" : "on",
      cancelled: known?.cancelled ?? "",
      status: known ? (known.valid ? "valid" : "cancelled") : "",
      owed: null,
      paid: 0,
      credited: 0,
      notices: [],
    };
    entries.push(entry);
    if (invoice.uuid) seen.set(invoice.uuid, entry);
  }

  // Relation 04 replaces an invoice, which the SAT only accepts together with its cancellation.
  for (const { invoice } of entries) {
    for (const { type, uuids } of invoice.relations) {
      if (type !== "04") continue;
      for (const uuid of uuids) {
        const old = seen.get(uuid);
        if (!old || old.state !== "on" || old.invoice === invoice) continue;
        const by = title(invoice);
        if (old.status === "valid") old.notices.push({ id: "replacedValid", values: [by] });
        else {
          old.state = "replaced";
          old.notices.push({ id: "replaced", values: [by] });
        }
      }
    }
  }

  const open = new Map<string, { number: number; date: string; after: number; count: number }>();
  for (const entry of entries) {
    const { invoice, state } = entry;
    if (state !== "on") continue;
    for (const payment of invoice.payments) {
      for (const doc of payment.docs) {
        const bill = seen.get(doc.uuid);
        if (!bill) {
          entry.notices.push({ id: "payNoInvoice", values: [`${doc.series}${doc.folio}` || doc.uuid] });
          continue;
        }
        if (bill.state === "cancelled") entry.notices.push({ id: "cancelledPaid", values: [title(bill.invoice)] });
        bill.paid += doc.paid;
        const last = open.get(doc.uuid);
        const newer = !last || doc.number > last.number || (doc.number === last.number && payment.date >= last.date);
        open.set(doc.uuid, { count: (last?.count ?? 0) + 1, ...(newer ? { number: doc.number, date: payment.date, after: doc.after } : { number: last.number, date: last.date, after: last.after }) });
      }
    }
    if (invoice.kind === "E") {
      const bills = invoice.relations.filter(({ type }) => type === "01" || type === "03").flatMap(({ uuids }) => uuids.flatMap((uuid) => seen.get(uuid) ?? []));
      const later = bills.filter((bill) => bill.invoice.method === "PPD");
      if (later.length && bills.length === 1 && bills[0].invoice.currency === invoice.currency) bills[0].credited += invoice.total;
      else if (later.length) entry.notices.push({ id: "creditMany", values: [String(bills.length)] });
    }
  }

  // The SAT gives its list by dates, and the issued apart from the received:
  // one that is missing only matters where the list has most of the others.
  const listed = new Map<string, { yes: number; all: number }>();
  const group = ({ side, invoice }: Entry) => `${side}|${invoice.date.slice(0, 7)}`;
  if (status.size) for (const entry of entries) {
    if (entry.invoice.kind === "R") continue;
    const one = listed.get(group(entry)) ?? { yes: 0, all: 0 };
    one.all++;
    if (entry.status) one.yes++;
    listed.set(group(entry), one);
  }
  const covers = (entry: Entry): boolean => {
    const one = listed.get(group(entry));
    return !!one && one.yes * 2 >= one.all;
  };
  for (const entry of entries) {
    const { invoice, notices, side, state } = entry;
    const { kind, method, form, currency, total } = invoice;
    if (!invoice.uuid) notices.push({ id: "unstamped", values: [] });
    if (side === "none") notices.push({ id: "stranger", values: [] });
    if (state !== "on") continue;
    if (!entry.status && invoice.uuid && kind !== "R" && covers(entry)) notices.push({ id: "unknownStatus", values: [] });
    if (!invoice.rate) notices.push({ id: "rate", values: [currency] });
    if (["I", "E", "T", "N"].includes(kind) && currency !== "XXX") {
      const made = invoice.subtotal - invoice.discount
        + sum(invoice.taxes.filter((one) => !one.exempt).map((one) => (one.held ? -one.amount : one.amount)))
        + sum(invoice.local.map((one) => (one.held ? -one.amount : one.amount)));
      // Each line may round its taxes on its own.
      if (Math.abs(made - total) > Math.max(5, invoice.lines.length)) notices.push({ id: "sum", values: [coin(made), coin(total)] });
    }
    if (kind !== "I") continue;
    if (side === "in" && form === "01" && (pesos(total, invoice.rate) ?? 0) > 200_000) notices.push({ id: "cash", values: [] });
    if (side === "in" && invoice.use === "S01") notices.push({ id: "noEffect", values: [] });
    if (method === "PUE" && form === "99") notices.push({ id: "pueOpen", values: [] });
    if (method !== "PPD") continue;
    if (form && form !== "99" && !invoice.version.startsWith("3.2")) notices.push({ id: "ppdForm", values: [form] });
    const last = open.get(invoice.uuid);
    // The last payment knows the balance better than we do: earlier ones may be missing from the pile.
    entry.owed = last ? last.after : Math.max(0, total - entry.credited);
    if (!last && entry.owed) notices.push({ id: "payMissing", values: [] });
    else if (last && Math.abs(total - entry.credited - entry.paid - last.after) > 1 && Math.abs(total - entry.paid - last.after) > 1) notices.push({ id: "payGap", values: [String(last.number), String(last.count)] });
  }
  return { entries, repeated };
}
const coin = (value: number) => (value / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "A 1024", or the start of its UUID. */
export const title = ({ series, folio, uuid }: Invoice): string => [series, folio].filter(Boolean).join(" ") || uuid.slice(0, 8) || "—";

export interface Sums {
  count: number;
  subtotal: number;
  discount: number;
  vat: number;
  ieps: number;
  heldVat: number;
  heldIsr: number;
  local: number;
  total: number;
}
export const none = (): Sums => ({ count: 0, subtotal: 0, discount: 0, vat: 0, ieps: 0, heldVat: 0, heldIsr: 0, local: 0, total: 0 });
/** Only what is sold or bought: no payments, payrolls or transfers. */
export const counts = (entry: Entry): boolean => entry.state === "on" && entry.side !== "none" && "IE".includes(entry.invoice.kind) && entry.invoice.rate > 0;
export function add(sums: Sums, { invoice }: Entry): Sums {
  const turn = (amount: number) => sign(invoice.kind) * (pesos(amount, invoice.rate) ?? 0);
  sums.count++;
  sums.subtotal += turn(invoice.subtotal);
  sums.discount += turn(invoice.discount);
  sums.vat += turn(taxSum(invoice, "IVA", false));
  sums.ieps += turn(taxSum(invoice, "IEPS", false));
  sums.heldVat += turn(taxSum(invoice, "IVA", true));
  sums.heldIsr += turn(taxSum(invoice, "ISR", true));
  sums.local += turn(sum(invoice.local.map((one) => (one.held ? -one.amount : one.amount))));
  sums.total += turn(invoice.total);
  return sums;
}

export interface Flow {
  /** VAT of what was collected and paid that month. */
  vatIn: number;
  vatOut: number;
  heldIn: number;
  heldOut: number;
}
/**
 * VAT by the month in which money moved: at once for PUE, with each payment
 * complement for PPD. `missed` counts payments whose VAT cannot be known. With
 * `only`, the rest still helps to know what each payment is for.
 */
export function flowOf(entries: Entry[], only?: Set<number>): { months: Map<string, Flow>; missed: number } {
  const months = new Map<string, Flow>();
  const bills = new Map(entries.map((entry) => [entry.invoice.uuid, entry]));
  let missed = 0;
  const put = (date: string, side: Side, tax: number, held: number) => {
    const month = monthOf(date);
    const flow = months.get(month) ?? { vatIn: 0, vatOut: 0, heldIn: 0, heldOut: 0 };
    if (side === "out") {
      flow.vatIn += tax;
      flow.heldIn += held;
    } else {
      flow.vatOut += tax;
      flow.heldOut += held;
    }
    months.set(month, flow);
  };
  for (const { id, invoice, state, side } of entries) {
    if (state !== "on" || side === "none" || (only && !only.has(id))) continue;
    if ("IE".includes(invoice.kind)) {
      if (invoice.kind === "I" && invoice.method === "PPD") continue;
      // A credit on an invoice that is paid later lowers the payments, which are already counted.
      if (invoice.kind === "E" && invoice.relations.some(({ type, uuids }) => ["01", "03"].includes(type) && uuids.some((uuid) => bills.get(uuid)?.invoice.method === "PPD"))) continue;
      if (!invoice.rate) {
        missed++;
        continue;
      }
      const turn = (amount: number) => sign(invoice.kind) * Math.round(amount * invoice.rate);
      put(invoice.date, side, turn(taxSum(invoice, "IVA", false)), turn(taxSum(invoice, "IVA", true)));
    }
    for (const payment of invoice.payments) {
      if (!payment.rate) {
        missed++;
        continue;
      }
      if (!payment.silent) {
        put(payment.date, side, Math.round(taxSum(payment, "IVA", false) * payment.rate), Math.round(taxSum(payment, "IVA", true) * payment.rate));
        continue;
      }
      // Version 1.0 has no taxes: each payment takes its share of the invoice's.
      for (const doc of payment.docs) {
        const bill = bills.get(doc.uuid)?.invoice;
        if (!bill?.total || !doc.equal) {
          missed++;
          continue;
        }
        const share = ((doc.paid / bill.total) / doc.equal) * payment.rate;
        put(payment.date, side, Math.round(taxSum(bill, "IVA", false) * share), Math.round(taxSum(bill, "IVA", true) * share));
      }
    }
  }
  return { months: new Map([...months].sort(([a], [b]) => (a < b ? -1 : 1))), missed };
}
