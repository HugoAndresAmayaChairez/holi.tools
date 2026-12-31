import { say } from "../i18n";
import { workbook, type Cell, type Sheet } from "../pdf/sheet";
import { add, counts, flowOf, monthOf, none, pesos, sign, taxSum, title, vat, type Entry, type Source, type Sums } from "./books";
import { both, nameOf } from "./catalog";
import { cents } from "./cfdi";
import { KINDS } from "./kinds";
import { NOTICES } from "./notices";

/** The words of a Mexican tax document stay in Spanish whatever the language of the page. */
const t = say("es");
const SIDES = { out: "Emitida", in: "Recibida", none: "De otros" };
const month = (key: string) => (/^\d{4}-\d\d$/.test(key) ? key : "Sin fecha");
const cash = (money: number | null): Cell => (money === null ? null : { money });
const day = (date: string): Cell => (date ? { date: date.slice(0, 10) } : null);
const num = (value: number): Cell => ({ number: value });

interface Column<T> {
  name: string;
  width: number;
  cell(row: T): Cell;
  sum?: true;
}
function sheet<T>(name: string, rows: T[], columns: Column<T>[]): Sheet {
  // A column nobody uses only makes the sheet harder to read.
  const cells = rows.map((row) => columns.map((one) => one.cell(row)));
  const empty = (at: number) => cells.every((row) => {
    const cell = row[at];
    return cell === null || cell === "" || (typeof cell === "object" && "money" in cell && !cell.money);
  });
  const kept = columns.map((_, at) => at).filter((at) => !rows.length || !empty(at) || /^(Total|Fecha|IVA)/.test(columns[at].name));
  return {
    name,
    head: kept.map((at) => columns[at].name),
    widths: kept.map((at) => columns[at].width),
    rows: cells.map((row) => kept.map((at) => row[at])),
    sums: rows.length ? kept.flatMap((at, place) => (columns[at].sum ? [place] : [])) : [],
  };
}

export interface Extra {
  repeated?: Source[];
  /** Address of the SAT's page for each invoice. */
  links?: Map<number, string>;
  /** The ones to write; the rest still explain what each payment is for. */
  only?: Set<number>;
  /** Names of the units, by code. */
  units?: Record<string, string>;
}
export function sheetsOf(all: Entry[], { repeated = [], links = new Map(), only, units = {} }: Extra = {}): Sheet[] {
  const entries = only ? all.filter(({ id }) => only.has(id)) : all;
  const live = entries.filter((entry) => entry.state === "on");
  const bills = live.filter(({ invoice }) => "IET".includes(invoice.kind));
  const inPesos = ({ invoice }: Entry, amount: number): Cell => cash(invoice.rate ? sign(invoice.kind) * pesos(amount, invoice.rate)! : null);
  const made: Sheet[] = [];

  /* By month, and by client or supplier */
  const group = (key: (entry: Entry) => string): { key: string; entry: Entry; sums: Sums }[] => {
    const found = new Map<string, { key: string; entry: Entry; sums: Sums }>();
    for (const entry of live) {
      if (!counts(entry)) continue;
      const id = `${key(entry)}|${entry.side}`;
      if (!found.has(id)) found.set(id, { key: key(entry), entry, sums: none() });
      add(found.get(id)!.sums, entry);
    }
    return [...found.values()];
  };
  const sums: Column<{ key: string; entry: Entry; sums: Sums }>[] = [
    { name: "Facturas", width: 10, cell: (row) => num(row.sums.count) },
    { name: "Subtotal", width: 15, cell: (row) => cash(row.sums.subtotal), sum: true },
    { name: "Descuento", width: 13, cell: (row) => cash(row.sums.discount), sum: true },
    { name: "IVA", width: 14, cell: (row) => cash(row.sums.vat), sum: true },
    { name: "IEPS", width: 13, cell: (row) => cash(row.sums.ieps), sum: true },
    { name: "IVA retenido", width: 14, cell: (row) => cash(row.sums.heldVat), sum: true },
    { name: "ISR retenido", width: 14, cell: (row) => cash(row.sums.heldIsr), sum: true },
    { name: "Impuestos locales", width: 16, cell: (row) => cash(row.sums.local), sum: true },
    { name: "Total", width: 15, cell: (row) => cash(row.sums.total), sum: true },
  ];
  const months = group((entry) => monthOf(entry.invoice.date)).sort((a, b) => (a.entry.side === b.entry.side ? a.key.localeCompare(b.key) : a.entry.side === "out" ? -1 : 1));
  // Money that comes in and money that goes out never share a sum.
  for (const [side, name] of [["out", "Emitidas por mes"], ["in", "Recibidas por mes"]] as const) {
    const rows = months.filter((row) => row.entry.side === side);
    if (rows.length) made.push(sheet(name, rows, [{ name: "Mes", width: 11, cell: (row) => month(row.key) }, ...sums]));
  }
  const flow = flowOf(all, only);
  if (flow.months.size) {
    made.push(sheet("IVA por mes", [...flow.months], [
      { name: "Mes", width: 11, cell: ([key]) => month(key) },
      { name: "IVA cobrado", width: 15, cell: ([, one]) => cash(one.vatIn), sum: true },
      { name: "IVA que te retuvieron", width: 21, cell: ([, one]) => cash(one.heldIn), sum: true },
      { name: "IVA pagado", width: 15, cell: ([, one]) => cash(one.vatOut), sum: true },
      { name: "IVA que retuviste", width: 18, cell: ([, one]) => cash(one.heldOut), sum: true },
      { name: "Cobrado menos retenido y pagado", width: 32, cell: ([, one]) => cash(one.vatIn - one.heldIn - (one.vatOut - one.heldOut)), sum: true },
    ]));
  }

  /* Every invoice */
  const other = ({ side, invoice }: Entry) => (side === "out" ? invoice.to : invoice.from);
  const columns: Column<Entry>[] = [
    { name: "Emitida o recibida", width: 17, cell: (row) => SIDES[row.side] },
    { name: "Tipo", width: 19, cell: (row) => KINDS[row.invoice.kind] },
    { name: "Fecha", width: 12, cell: (row) => day(row.invoice.date) },
    { name: "Serie", width: 8, cell: (row) => row.invoice.series },
    { name: "Folio", width: 11, cell: (row) => row.invoice.folio },
    { name: "RFC emisor", width: 16, cell: (row) => row.invoice.from.rfc },
    { name: "Emisor", width: 34, cell: (row) => row.invoice.from.name },
    { name: "RFC receptor", width: 16, cell: (row) => row.invoice.to.rfc },
    { name: "Receptor", width: 34, cell: (row) => row.invoice.to.name },
    { name: "Conceptos", width: 40, cell: (row) => row.invoice.lines.map((line) => line.text).join("; ").slice(0, 300) },
    { name: "Uso", width: 26, cell: (row) => both("use", row.invoice.use) },
    { name: "Método de pago", width: 15, cell: (row) => row.invoice.method },
    { name: "Forma de pago", width: 30, cell: (row) => (/^\d\d$/.test(row.invoice.form) ? both("form", row.invoice.form) : row.invoice.form) },
    { name: "Subtotal", width: 14, cell: (row) => inPesos(row, row.invoice.subtotal), sum: true },
    { name: "Descuento", width: 13, cell: (row) => inPesos(row, row.invoice.discount), sum: true },
    { name: "Base IVA 16 %", width: 15, cell: (row) => inPesos(row, vat(row.invoice.taxes, 0.16).base), sum: true },
    { name: "IVA 16 %", width: 13, cell: (row) => inPesos(row, vat(row.invoice.taxes, 0.16).amount), sum: true },
    { name: "Base IVA 8 %", width: 14, cell: (row) => inPesos(row, vat(row.invoice.taxes, 0.08).base), sum: true },
    { name: "IVA 8 %", width: 13, cell: (row) => inPesos(row, vat(row.invoice.taxes, 0.08).amount), sum: true },
    { name: "Base IVA 0 %", width: 14, cell: (row) => inPesos(row, vat(row.invoice.taxes, 0).base), sum: true },
    { name: "Exento de IVA", width: 14, cell: (row) => inPesos(row, vat(row.invoice.taxes, "exempt").base), sum: true },
    { name: "IVA total", width: 13, cell: (row) => inPesos(row, taxSum(row.invoice, "IVA", false)), sum: true },
    { name: "IEPS", width: 12, cell: (row) => inPesos(row, taxSum(row.invoice, "IEPS", false)), sum: true },
    { name: "IVA retenido", width: 13, cell: (row) => inPesos(row, taxSum(row.invoice, "IVA", true)), sum: true },
    { name: "ISR retenido", width: 13, cell: (row) => inPesos(row, taxSum(row.invoice, "ISR", true)), sum: true },
    { name: "Impuestos locales", width: 16, cell: (row) => inPesos(row, row.invoice.local.reduce((all, one) => all + (one.held ? -one.amount : one.amount), 0)), sum: true },
    { name: "Total", width: 15, cell: (row) => inPesos(row, row.invoice.total), sum: true },
    { name: "Moneda", width: 9, cell: (row) => (row.invoice.currency === "MXN" ? "" : row.invoice.currency) },
    { name: "Tipo de cambio", width: 14, cell: (row) => (row.invoice.currency === "MXN" || !row.invoice.rate ? null : num(row.invoice.rate)) },
    { name: "Total en su moneda", width: 18, cell: (row) => (row.invoice.currency === "MXN" ? null : cash(sign(row.invoice.kind) * row.invoice.total)) },
    { name: "Folio fiscal (UUID)", width: 39, cell: (row) => row.invoice.uuid },
    { name: "Relacionada con", width: 39, cell: (row) => row.invoice.relations.map(({ type, uuids }) => `${nameOf("relation", type)}: ${uuids.join(", ")}`).join("; ") },
    { name: "En la lista del SAT", width: 18, cell: (row) => ({ "": "", valid: "Vigente", cancelled: "Cancelada" })[row.status] },
    { name: "Verificar", width: 14, cell: (row) => (links.get(row.id) ? { link: links.get(row.id)!, text: "Ver en el SAT" } : null) },
    { name: "Archivo", width: 42, cell: (row) => row.file },
  ];
  const byDate = (a: Entry, b: Entry) => a.invoice.date.localeCompare(b.invoice.date);
  for (const [side, name] of [["out", "Emitidas"], ["in", "Recibidas"], ["none", "De otros RFC"]] as const) {
    const rows = bills.filter((entry) => entry.side === side).sort(byDate);
    if (rows.length) made.push(sheet(name, rows, columns.slice(1)));
  }

  /* What each one sells */
  const lines = bills.sort(byDate).flatMap((entry) => entry.invoice.lines.map((line) => ({ entry, line })));
  if (lines.length) {
    const held = (row: (typeof lines)[number], tax: string, is: boolean) =>
      // Version 3 only gives taxes for the whole invoice in many cases: nothing is not the same as zero.
      !row.line.taxes.length && row.entry.invoice.version < "4" ? null : inPesos(row.entry, taxSum(row.line, tax, is));
    made.push(sheet("Conceptos", lines, [
      { name: "Emitida o recibida", width: 17, cell: (row) => SIDES[row.entry.side] },
      { name: "Fecha", width: 12, cell: (row) => day(row.entry.invoice.date) },
      { name: "Factura", width: 13, cell: (row) => title(row.entry.invoice) },
      { name: "Cliente o proveedor", width: 34, cell: (row) => other(row.entry).name || other(row.entry).rfc },
      { name: "Clave SAT", width: 11, cell: (row) => row.line.key },
      { name: "Código", width: 14, cell: (row) => row.line.code },
      { name: "Descripción", width: 50, cell: (row) => row.line.text },
      { name: "Cantidad", width: 10, cell: (row) => num(row.line.quantity) },
      { name: "Unidad", width: 13, cell: (row) => row.line.unitName || units[row.line.unit] || row.line.unit },
      { name: "Precio", width: 13, cell: (row) => inPesos(row.entry, cents(row.line.price)) },
      { name: "Importe", width: 14, cell: (row) => inPesos(row.entry, cents(row.line.amount)), sum: true },
      { name: "Descuento", width: 13, cell: (row) => inPesos(row.entry, cents(row.line.discount)), sum: true },
      { name: "IVA", width: 13, cell: (row) => held(row, "IVA", false), sum: true },
      { name: "IEPS", width: 12, cell: (row) => held(row, "IEPS", false), sum: true },
      { name: "IVA retenido", width: 13, cell: (row) => held(row, "IVA", true), sum: true },
      { name: "ISR retenido", width: 13, cell: (row) => held(row, "ISR", true), sum: true },
      { name: "Folio fiscal (UUID)", width: 39, cell: (row) => row.entry.invoice.uuid },
    ]));
  }

  /* Who owes what */
  const owed = live.filter((entry) => entry.owed && entry.side !== "none").sort(byDate);
  for (const [side, name, who] of [["out", "Por cobrar", "Cliente"], ["in", "Por pagar", "Proveedor"]] as const) {
    const rows = owed.filter((entry) => entry.side === side);
    if (!rows.length) continue;
    made.push(sheet(name, rows, [
      { name: "Fecha", width: 12, cell: (row) => day(row.invoice.date) },
      { name: "Factura", width: 13, cell: (row) => title(row.invoice) },
      { name: `RFC ${who.toLowerCase()}`, width: 16, cell: (row) => other(row).rfc },
      { name: who, width: 36, cell: (row) => other(row).name },
      { name: "Moneda", width: 9, cell: (row) => row.invoice.currency },
      { name: "Total de la factura", width: 18, cell: (row) => cash(row.invoice.total) },
      { name: "Pagos encontrados", width: 18, cell: (row) => cash(row.paid) },
      { name: "Notas de crédito", width: 17, cell: (row) => cash(row.credited) },
      { name: "Falta", width: 15, cell: (row) => cash(row.owed) },
      { name: "Falta en pesos", width: 15, cell: (row) => cash(pesos(row.owed!, row.invoice.rate)), sum: true },
      { name: "Folio fiscal (UUID)", width: 39, cell: (row) => row.invoice.uuid },
    ]));
  }

  const payments = live.sort(byDate).flatMap((entry) => entry.invoice.payments.flatMap((payment) => (payment.docs.length ? payment.docs : [null]).map((doc, at) => ({ entry, payment, doc, first: !at }))));
  if (payments.length) {
    const share = (payment: (typeof payments)[number]["payment"], amount: number) => cash(pesos(amount, payment.rate));
    made.push(sheet("Pagos", payments, [
      { name: "Emitido o recibido", width: 17, cell: (row) => ({ out: "Emitido", in: "Recibido", none: "De otros" })[row.entry.side] },
      { name: "Fecha de pago", width: 14, cell: (row) => day(row.payment.date) },
      { name: "Complemento", width: 13, cell: (row) => title(row.entry.invoice) },
      { name: "Cliente o proveedor", width: 34, cell: (row) => other(row.entry).name || other(row.entry).rfc },
      { name: "Forma de pago", width: 30, cell: (row) => both("form", row.payment.form) },
      { name: "Operación", width: 16, cell: (row) => row.payment.operation },
      // The same payment can cover many invoices: its amount goes once, so the column can be added up.
      { name: "Monto del pago en pesos", width: 23, cell: (row) => (row.first ? share(row.payment, row.payment.amount) : null), sum: true },
      { name: "IVA del pago", width: 13, cell: (row) => (row.first ? share(row.payment, taxSum(row.payment, "IVA", false)) : null), sum: true },
      { name: "IVA retenido del pago", width: 20, cell: (row) => (row.first ? share(row.payment, taxSum(row.payment, "IVA", true)) : null), sum: true },
      { name: "Factura que paga", width: 17, cell: (row) => (row.doc ? [row.doc.series, row.doc.folio].filter(Boolean).join(" ") : "") },
      { name: "Parcialidad", width: 11, cell: (row) => (row.doc?.number ? num(row.doc.number) : null) },
      { name: "Moneda de la factura", width: 19, cell: (row) => row.doc?.currency ?? "" },
      { name: "Saldo anterior", width: 14, cell: (row) => cash(row.doc?.before ?? null) },
      { name: "Pagado", width: 14, cell: (row) => cash(row.doc?.paid ?? null) },
      { name: "Saldo que queda", width: 15, cell: (row) => cash(row.doc?.after ?? null) },
      { name: "UUID de la factura", width: 39, cell: (row) => row.doc?.uuid ?? "" },
      { name: "UUID del complemento", width: 39, cell: (row) => row.entry.invoice.uuid },
    ]));
  }

  /* Clients and suppliers */
  const people = group((entry) => other(entry).rfc).sort((a, b) => b.sums.total - a.sums.total);
  for (const [side, name, who] of [["out", "Clientes", "Cliente"], ["in", "Proveedores", "Proveedor"]] as const) {
    const rows = people.filter((row) => row.entry.side === side);
    if (rows.length) made.push(sheet(name, rows, [{ name: "RFC", width: 16, cell: (row) => row.key }, { name: who, width: 40, cell: (row) => other(row.entry).name }, ...sums]));
  }

  /* Payroll */
  const slips = live.flatMap((entry) => entry.invoice.payroll.map((slip) => ({ entry, slip })));
  if (slips.length) {
    made.push(sheet("Nómina", slips, [
      { name: "Fecha de pago", width: 14, cell: (row) => day(row.slip.paid) },
      { name: "Del", width: 12, cell: (row) => day(row.slip.from) },
      { name: "Al", width: 12, cell: (row) => day(row.slip.to) },
      { name: "Días", width: 8, cell: (row) => num(row.slip.days) },
      { name: "Tipo", width: 14, cell: (row) => ({ O: "Ordinaria", E: "Extraordinaria" })[row.slip.type] ?? row.slip.type },
      { name: "Patrón", width: 32, cell: (row) => row.entry.invoice.from.name || row.entry.invoice.from.rfc },
      { name: "Empleado", width: 34, cell: (row) => row.entry.invoice.to.name },
      { name: "RFC empleado", width: 16, cell: (row) => row.entry.invoice.to.rfc },
      { name: "CURP", width: 21, cell: (row) => row.slip.curp },
      { name: "Seguro social", width: 14, cell: (row) => row.slip.nss },
      { name: "Número", width: 10, cell: (row) => row.slip.employee },
      { name: "Departamento", width: 20, cell: (row) => row.slip.department },
      { name: "Puesto", width: 22, cell: (row) => row.slip.job },
      { name: "Percepciones gravadas", width: 21, cell: (row) => cash(part(row.slip, "taxed")), sum: true },
      { name: "Percepciones exentas", width: 20, cell: (row) => cash(part(row.slip, "exempt")), sum: true },
      { name: "Otros pagos", width: 13, cell: (row) => cash(row.slip.others), sum: true },
      { name: "ISR", width: 13, cell: (row) => cash(row.slip.isr), sum: true },
      { name: "Otras deducciones", width: 17, cell: (row) => cash(row.slip.deductions - row.slip.isr), sum: true },
      { name: "Total neto", width: 14, cell: (row) => cash(row.slip.perceptions + row.slip.others - row.slip.deductions), sum: true },
      { name: "Folio fiscal (UUID)", width: 39, cell: (row) => row.entry.invoice.uuid },
    ]));
    made.push(sheet("Nómina por concepto", slips.flatMap((row) => row.slip.items.map((item) => ({ ...row, item }))), [
      { name: "Fecha de pago", width: 14, cell: (row) => day(row.slip.paid) },
      { name: "Empleado", width: 34, cell: (row) => row.entry.invoice.to.name },
      { name: "Grupo", width: 14, cell: (row) => ({ perception: "Percepción", deduction: "Deducción", other: "Otro pago" })[row.item.group] },
      { name: "Clave SAT", width: 38, cell: (row) => both(row.item.group, row.item.key) },
      { name: "Concepto", width: 34, cell: (row) => row.item.text },
      { name: "Gravado o importe", width: 18, cell: (row) => cash((row.item.group === "deduction" ? -1 : 1) * row.item.taxed), sum: true },
      { name: "Exento", width: 13, cell: (row) => cash((row.item.group === "deduction" ? -1 : 1) * row.item.exempt), sum: true },
    ]));
  }

  const held = live.filter((entry) => entry.invoice.held);
  if (held.length) {
    made.push(sheet("Retenciones", held.flatMap((entry) => (entry.invoice.held!.items.length ? entry.invoice.held!.items : [null]).map((item, at) => ({ entry, item, first: !at }))), [
      { name: "Fecha", width: 12, cell: (row) => day(row.entry.invoice.date) },
      { name: "RFC emisor", width: 16, cell: (row) => row.entry.invoice.from.rfc },
      { name: "Emisor", width: 34, cell: (row) => row.entry.invoice.from.name },
      { name: "RFC receptor", width: 16, cell: (row) => row.entry.invoice.to.rfc },
      { name: "Receptor", width: 34, cell: (row) => row.entry.invoice.to.name },
      { name: "Retención", width: 36, cell: (row) => both("retention", row.entry.invoice.held!.key) },
      { name: "Periodo", width: 14, cell: ({ entry: { invoice: { held: one } } }) => `${one!.from} a ${one!.to} de ${one!.year}` },
      { name: "Monto de la operación", width: 21, cell: (row) => (row.first ? cash(row.entry.invoice.total) : null), sum: true },
      { name: "Gravado", width: 14, cell: (row) => (row.first ? cash(row.entry.invoice.held!.taxed) : null), sum: true },
      { name: "Exento", width: 14, cell: (row) => (row.first ? cash(row.entry.invoice.held!.exempt) : null), sum: true },
      { name: "Impuesto", width: 10, cell: (row) => row.item?.tax ?? "" },
      { name: "Base", width: 14, cell: (row) => cash(row.item?.base ?? null) },
      { name: "Retenido", width: 14, cell: (row) => cash(row.item?.amount ?? null), sum: true },
      { name: "Folio fiscal (UUID)", width: 39, cell: (row) => row.entry.invoice.uuid },
    ]));
  }

  const out = entries.filter((entry) => entry.state !== "on");
  if (out.length) {
    made.push(sheet("Canceladas y sustituidas", out, [
      { name: "Estado", width: 13, cell: (row) => (row.state === "cancelled" ? "Cancelada" : "Sustituida") },
      { name: "Fecha de cancelación", width: 20, cell: (row) => day(row.cancelled) },
      ...columns.filter(({ name }) => !["Verificar", "En la lista del SAT"].includes(name)).map((one) => ({ ...one, sum: undefined })),
    ]));
  }

  const notices = [
    ...entries.flatMap((entry) => entry.notices.map((notice) => ({ file: entry.file, invoice: entry.invoice, text: t(NOTICES[notice.id], ...notice.values) }))),
    ...repeated.map(({ file, invoice }) => ({ file, invoice, text: t(NOTICES.repeated) })),
  ];
  if (notices.length) {
    made.push(sheet("Avisos", notices, [
      { name: "Factura", width: 14, cell: (row) => title(row.invoice) },
      { name: "Fecha", width: 12, cell: (row) => day(row.invoice.date) },
      { name: "Emisor", width: 32, cell: (row) => row.invoice.from.name || row.invoice.from.rfc },
      { name: "Aviso", width: 90, cell: (row) => row.text },
      { name: "Folio fiscal (UUID)", width: 39, cell: (row) => row.invoice.uuid },
      { name: "Archivo", width: 42, cell: (row) => row.file },
    ]));
  }
  const notes = [
    "Las cantidades están en pesos. Las de otra moneda usan el tipo de cambio que trae cada factura.",
    "Las notas de crédito van en negativo, para que los totales ya las descuenten.",
    "El renglón de arriba suma solo lo que se ve: cambia al filtrar.",
    "Las canceladas y las sustituidas están en su propia hoja y no se suman.",
    "IVA por mes: las facturas PUE cuentan en el mes en que se emitieron y las PPD cuando hay un complemento de pago, en el mes del pago.",
    ...(flow.missed ? [`IVA por mes: ${flow.missed} no se ${flow.missed === 1 ? "pudo" : "pudieron"} contar porque falta la factura que pagan o el tipo de cambio.`] : []),
    "Un XML no dice si después se canceló. Para saberlo, abre también la lista (Metadata) de la descarga masiva del SAT.",
    "Es un apoyo para revisar y no sustituye a tu declaración ni a tu contador.",
  ];
  made.push({ name: "Cómo se calculó", head: ["Cómo se calculó"], widths: [130], rows: notes.map((note) => [note]) });
  return made;
}
const part = (slip: { items: { group: string; taxed: number; exempt: number }[] }, which: "taxed" | "exempt") =>
  slip.items.filter((one) => one.group === "perception").reduce((all, one) => all + one[which], 0);

export const excelOf = (all: Entry[], extra?: Extra): Uint8Array => workbook(sheetsOf(all, extra));
