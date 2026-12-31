import { attr, kid, kids, type Node } from "./xml";

/** I income, E credit note, P payment, N payroll, T transfer; R is a withholding certificate, a file of its own. */
export type Kind = "I" | "E" | "P" | "N" | "T" | "R";
export interface Party {
  rfc: string;
  name: string;
}
export interface Tax {
  /** IVA, IEPS or ISR. */
  tax: string;
  held: boolean;
  exempt: boolean;
  /** 0.16, or an amount per unit when `quota`. */
  rate: number;
  quota: boolean;
  /** In cents of the invoice's currency. */
  base: number;
  amount: number;
}
export interface Line {
  key: string;
  code: string;
  quantity: number;
  unit: string;
  unitName: string;
  text: string;
  price: number;
  amount: number;
  discount: number;
  object: string;
  taxes: Tax[];
}
export interface Paid {
  uuid: string;
  series: string;
  folio: string;
  currency: string;
  /** Units of the invoice's currency for one of the payment's. */
  equal: number;
  number: number;
  before: number;
  paid: number;
  after: number;
}
export interface Payment {
  date: string;
  form: string;
  currency: string;
  rate: number;
  amount: number;
  operation: string;
  docs: Paid[];
  /** Version 1.0 of the complement never says the taxes. */
  silent: boolean;
  taxes: Tax[];
}
export interface Pay {
  key: string;
  code: string;
  text: string;
  group: "perception" | "deduction" | "other";
  taxed: number;
  exempt: number;
}
export interface Payroll {
  type: string;
  paid: string;
  from: string;
  to: string;
  days: number;
  employee: string;
  curp: string;
  nss: string;
  department: string;
  job: string;
  daily: number;
  perceptions: number;
  deductions: number;
  others: number;
  isr: number;
  items: Pay[];
}
export interface Invoice {
  kind: Kind;
  version: string;
  uuid: string;
  date: string;
  stamped: string;
  series: string;
  folio: string;
  from: Party;
  to: Party;
  regime: string;
  use: string;
  currency: string;
  /** Pesos for one unit of its currency; 0 when the file does not say. */
  rate: number;
  subtotal: number;
  discount: number;
  total: number;
  method: string;
  form: string;
  taxes: Tax[];
  local: { held: boolean; name: string; amount: number }[];
  relations: { type: string; uuids: string[] }[];
  lines: Line[];
  payments: Payment[];
  payroll: Payroll[];
  /** Only for withholding certificates. */
  held?: { key: string; text: string; from: string; to: string; year: string; taxed: number; exempt: number; items: { tax: string; base: number; amount: number; kind: string }[] };
  /** Names of the complements, without the stamp. */
  extras: string[];
}

const TAXES: Record<string, string> = { "001": "ISR", "002": "IVA", "003": "IEPS", "01": "ISR", "02": "IVA", "03": "IEPS", "1": "ISR", "2": "IVA", "3": "IEPS" };
const number = (text: string): number => {
  const value = Number(text.replace(/,/g, "") || 0);
  return Number.isFinite(value) ? value : 0;
};
/** Cents without the errors of binary fractions: 1.005 is 101. */
export const cents = (value: number): number => {
  const made = Math.round(Number(`${Math.abs(value).toFixed(8)}e2`));
  return value < 0 && made ? -made : made;
};
const money = (node: Node | undefined, ...names: string[]): number => cents(number(attr(node, ...names)));
const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const time = (text: string): string => text.replace(/(\.\d+)?(Z|[+-]\d\d:\d\d)?$/, "");

function taxOf(node: Node, held: boolean, tail = ""): Tax {
  const name = attr(node, `Impuesto${tail}`);
  const factor = attr(node, `TipoFactor${tail}`);
  const old = attr(node, "tasa");
  return {
    tax: TAXES[name] ?? name.toUpperCase(),
    held,
    exempt: factor === "Exento",
    // Version 3.2 writes 16.00 where the others write 0.160000.
    rate: old ? number(old) / 100 : number(attr(node, `TasaOCuota${tail}`)),
    quota: factor === "Cuota",
    base: money(node, `Base${tail}`),
    amount: money(node, `Importe${tail}`),
  };
}
function taxesIn(node: Node | undefined, tail = ""): Tax[] {
  return [
    ...kids(kid(node, `Traslados${tail}`), `Traslado${tail}`).map((one) => taxOf(one, false, tail)),
    ...kids(kid(node, `Retenciones${tail}`), `Retencion${tail}`).map((one) => taxOf(one, true, tail)),
  ];
}
/** Taxes of the lines added up by kind and rate. */
function addUp(taxes: Tax[]): Tax[] {
  const found = new Map<string, Tax>();
  for (const one of taxes) {
    const key = [one.tax, one.held, one.exempt, one.quota, one.rate].join();
    const same = found.get(key);
    if (!same) found.set(key, { ...one });
    else {
      same.base += one.base;
      same.amount += one.amount;
    }
  }
  return [...found.values()];
}
/** The totals the file declares, completed with what it only says line by line: the bases before 4.0 and what is exempt. */
function taxesOf(root: Node, lines: Line[]): Tax[] {
  const detail = addUp(lines.flatMap((line) => line.taxes));
  const declared = taxesIn(kid(root, "Impuestos"));
  for (const one of declared) {
    if (one.base) continue;
    const same = detail.filter((other) => other.tax === one.tax && other.held === one.held && !other.exempt && (one.held || other.rate === one.rate));
    one.base = sum(same.map((other) => other.base)) || (one.rate && !one.quota ? Math.round(one.amount / one.rate) : 0);
    // Withholdings are declared without their rate.
    if (one.held && !one.rate && new Set(same.map((other) => other.rate)).size === 1) one.rate = same[0].rate;
  }
  return [...declared, ...detail.filter((one) => one.exempt && !declared.some((other) => other.exempt && other.tax === one.tax))];
}

function lineOf(node: Node): Line {
  return {
    key: attr(node, "ClaveProdServ"),
    code: attr(node, "NoIdentificacion"),
    quantity: number(attr(node, "Cantidad")),
    unit: attr(node, "ClaveUnidad"),
    unitName: attr(node, "Unidad"),
    text: attr(node, "Descripcion").replace(/\s+/g, " "),
    price: number(attr(node, "ValorUnitario")),
    amount: number(attr(node, "Importe")),
    discount: number(attr(node, "Descuento")),
    object: attr(node, "ObjetoImp"),
    taxes: taxesIn(kid(node, "Impuestos")),
  };
}
function paymentOf(node: Node, silent: boolean): Payment {
  const currency = attr(node, "MonedaP") || "MXN";
  return {
    date: time(attr(node, "FechaPago")),
    form: attr(node, "FormaDePagoP"),
    currency,
    rate: currency === "MXN" ? 1 : number(attr(node, "TipoCambioP")),
    amount: money(node, "Monto"),
    operation: attr(node, "NumOperacion"),
    docs: kids(node, "DoctoRelacionado").map((one) => {
      const own = attr(one, "MonedaDR") || currency;
      const before = money(one, "ImpSaldoAnt");
      // Version 1.0 lets a payment for a single invoice leave its amount out.
      const paid = attr(one, "ImpPagado") ? money(one, "ImpPagado") : money(node, "Monto");
      return {
        uuid: attr(one, "IdDocumento").toUpperCase(),
        series: attr(one, "Serie"),
        folio: attr(one, "Folio"),
        currency: own,
        equal: own === currency ? 1 : number(attr(one, "EquivalenciaDR", "TipoCambioDR")),
        number: number(attr(one, "NumParcialidad")),
        before,
        paid,
        after: attr(one, "ImpSaldoInsoluto") ? money(one, "ImpSaldoInsoluto") : Math.max(0, before - paid),
      };
    }),
    silent,
    taxes: kid(node, "ImpuestosP") ? taxesIn(kid(node, "ImpuestosP"), "P") : [],
  };
}
function payrollOf(node: Node): Payroll {
  const to = kid(node, "Receptor");
  const items: Pay[] = [
    ...kids(kid(node, "Percepciones"), "Percepcion").map((one) => ({ group: "perception" as const, key: attr(one, "TipoPercepcion"), code: attr(one, "Clave"), text: attr(one, "Concepto"), taxed: money(one, "ImporteGravado"), exempt: money(one, "ImporteExento") })),
    ...kids(kid(node, "Deducciones"), "Deduccion").map((one) => ({ group: "deduction" as const, key: attr(one, "TipoDeduccion"), code: attr(one, "Clave"), text: attr(one, "Concepto"), taxed: attr(one, "Importe") ? money(one, "Importe") : money(one, "ImporteGravado"), exempt: money(one, "ImporteExento") })),
    ...kids(kid(node, "OtrosPagos"), "OtroPago").map((one) => ({ group: "other" as const, key: attr(one, "TipoOtroPago"), code: attr(one, "Clave"), text: attr(one, "Concepto"), taxed: money(one, "Importe"), exempt: 0 })),
  ];
  const total = (group: Pay["group"]) => sum(items.filter((one) => one.group === group).map((one) => one.taxed + one.exempt));
  return {
    type: attr(node, "TipoNomina"),
    paid: attr(node, "FechaPago"),
    from: attr(node, "FechaInicialPago"),
    to: attr(node, "FechaFinalPago"),
    days: number(attr(node, "NumDiasPagados")),
    // Version 1.1 had the employee in the same node.
    employee: attr(to ?? node, "NumEmpleado"),
    curp: attr(to ?? node, "Curp"),
    nss: attr(to ?? node, "NumSeguridadSocial"),
    department: attr(to ?? node, "Departamento"),
    job: attr(to ?? node, "Puesto"),
    daily: money(to ?? node, "SalarioDiarioIntegrado"),
    perceptions: attr(node, "TotalPercepciones") ? money(node, "TotalPercepciones") : total("perception"),
    deductions: attr(node, "TotalDeducciones") ? money(node, "TotalDeducciones") : total("deduction"),
    others: attr(node, "TotalOtrosPagos") ? money(node, "TotalOtrosPagos") : total("other"),
    isr: sum(items.filter((one) => one.group === "deduction" && one.key === "002").map((one) => one.taxed + one.exempt)),
    items,
  };
}

/** Every complement of an invoice; some programs split them in several nodes. */
export const complements = (root: Node): Node[] => kids(root, "Complemento").flatMap((one) => one.kids);
export const stampOf = (root: Node): Node | undefined => complements(root).find((one) => one.name === "TimbreFiscalDigital");

/** What an invoice says, or null when the file is some other XML. */
export function readInvoice(root: Node): Invoice | null {
  if (root.name === "Retenciones" && attr(root, "Version")) return readHeld(root);
  if (root.name !== "Comprobante") return null;
  const version = attr(root, "Version");
  const stamp = stampOf(root);
  const extras = complements(root);
  const old = attr(root, "TipoDeComprobante");
  const kind = (({ ingreso: "I", egreso: "E", traslado: "T" }) as Record<string, Kind>)[old.toLowerCase()] ?? (old.toUpperCase() as Kind);
  if (!"IEPNT".includes(kind) || !kind) return null;
  const from = kid(root, "Emisor");
  const to = kid(root, "Receptor");
  const lines = kids(kid(root, "Conceptos"), "Concepto").map(lineOf);
  // Before 3.3 the currency was free text, often missing.
  const money_ = attr(root, "Moneda").toUpperCase();
  const currency = /^[A-Z]{3}$/.test(money_) ? (money_ === "MXP" ? "MXN" : money_) : /DOLAR|DÓLAR|USD/.test(money_) ? "USD" : "MXN";
  const payroll = extras.filter((one) => one.name === "Nomina").map(payrollOf);
  return {
    kind: payroll.length ? "N" : kind,
    version,
    uuid: attr(stamp, "UUID").toUpperCase(),
    date: time(attr(root, "Fecha")),
    stamped: time(attr(stamp, "FechaTimbrado")),
    series: attr(root, "Serie"),
    folio: attr(root, "Folio"),
    from: { rfc: attr(from, "Rfc").toUpperCase(), name: attr(from, "Nombre") },
    to: { rfc: attr(to, "Rfc").toUpperCase(), name: attr(to, "Nombre") },
    regime: attr(from, "RegimenFiscal") || attr(kid(from, "RegimenFiscal"), "Regimen"),
    use: attr(to, "UsoCFDI"),
    currency,
    rate: currency === "MXN" || currency === "XXX" ? 1 : number(attr(root, "TipoCambio")),
    subtotal: money(root, "SubTotal"),
    discount: money(root, "Descuento"),
    total: money(root, "Total"),
    method: (/PUE|PPD/.exec(attr(root, "MetodoPago")) ?? [""])[0],
    form: attr(root, version.startsWith("3.2") ? "MetodoDePago" : "FormaPago"),
    taxes: taxesOf(root, lines),
    local: extras.filter((one) => one.name === "ImpuestosLocales").flatMap((one) => [
      ...kids(one, "TrasladosLocales").map((tax) => ({ held: false, name: attr(tax, "ImpLocTrasladado"), amount: money(tax, "Importe") })),
      ...kids(one, "RetencionesLocales").map((tax) => ({ held: true, name: attr(tax, "ImpLocRetenido"), amount: money(tax, "Importe") })),
    ]),
    relations: kids(root, "CfdiRelacionados").map((one) => ({ type: attr(one, "TipoRelacion"), uuids: kids(one, "CfdiRelacionado").map((other) => attr(other, "UUID").toUpperCase()) })),
    lines,
    payments: extras.filter((one) => one.name === "Pagos").flatMap((one) => kids(one, "Pago").map((payment) => paymentOf(payment, attr(one, "Version") === "1.0"))),
    payroll,
    extras: extras.map((one) => one.name).filter((name) => name !== "TimbreFiscalDigital"),
  };
}

function readHeld(root: Node): Invoice {
  const stamp = stampOf(root);
  const from = kid(root, "Emisor");
  const to = kid(root, "Receptor");
  const person = kid(to, "Nacional") ?? kid(to, "Extranjero");
  const period = kid(root, "Periodo");
  const totals = kid(root, "Totales");
  const items = kids(totals, "ImpRetenidos").map((one) => ({
    tax: TAXES[attr(one, "ImpuestoRet", "Impuesto")] ?? attr(one, "ImpuestoRet", "Impuesto"),
    base: money(one, "BaseRet"),
    amount: money(one, "MontoRet"),
    kind: attr(one, "TipoPagoRet"),
  }));
  return {
    kind: "R",
    version: attr(root, "Version"),
    uuid: attr(stamp, "UUID").toUpperCase(),
    date: time(attr(root, "FechaExp")),
    stamped: time(attr(stamp, "FechaTimbrado")),
    series: "",
    folio: attr(root, "FolioInt"),
    from: { rfc: attr(from, "RfcE", "RFCEmisor").toUpperCase(), name: attr(from, "NomDenRazSocE") },
    to: { rfc: attr(person, "RfcR", "RFCRecep").toUpperCase() || (kid(to, "Extranjero") ? "XEXX010101000" : ""), name: attr(person, "NomDenRazSocR") },
    regime: attr(from, "RegimenFiscalE"),
    use: "",
    currency: "MXN",
    rate: 1,
    subtotal: money(totals, "MontoTotOperacion"),
    discount: 0,
    total: money(totals, "MontoTotOperacion"),
    method: "",
    form: "",
    taxes: items.map(({ tax, base, amount }) => ({ tax, held: true, exempt: false, rate: 0, quota: false, base, amount })),
    local: [],
    relations: [],
    lines: [],
    payments: [],
    payroll: [],
    held: {
      key: attr(root, "CveRetenc"),
      text: attr(root, "DescRetenc"),
      from: attr(period, "MesIni"),
      to: attr(period, "MesFin"),
      year: attr(period, "Ejercicio", "Ejerc"),
      taxed: money(totals, "MontoTotGrav"),
      exempt: money(totals, "MontoTotExent"),
      items,
    },
    extras: complements(root).map((one) => one.name).filter((name) => name !== "TimbreFiscalDigital"),
  };
}

/** Address of the SAT page that says if the invoice is still valid. It is also what the QR code holds. */
export function checkUrl(root: Node): string {
  const uuid = attr(stampOf(root), "UUID");
  if (!uuid) return "";
  const seal = attr(root, "Sello").slice(-8);
  if (root.name === "Retenciones") {
    const to = kid(root, "Receptor");
    const rfc = attr(kid(to, "Nacional"), "RfcR", "RFCRecep");
    const foreign = attr(kid(to, "Extranjero"), "NumRegIdTribR", "NumRegIdTrib");
    const who = rfc ? `&rr=${encodeURIComponent(rfc)}` : foreign ? `&nr=${encodeURIComponent(foreign)}` : "";
    return `https://prodretencionverificacion.clouda.sat.gob.mx/?id=${uuid}&re=${encodeURIComponent(attr(kid(root, "Emisor"), "RfcE", "RFCEmisor"))}${who}&tt=${attr(kid(root, "Totales"), "MontoTotOperacion")}&fe=${encodeURIComponent(seal)}`;
  }
  return `https://verificacfdi.facturaelectronica.sat.gob.mx/default.aspx?id=${uuid}&re=${encodeURIComponent(attr(kid(root, "Emisor"), "Rfc"))}&rr=${encodeURIComponent(attr(kid(root, "Receptor"), "Rfc"))}&tt=${attr(root, "Total")}&fe=${encodeURIComponent(seal)}`;
}

/** "Cadena original del complemento de certificación digital del SAT". */
export function stampChain(stamp: Node): string {
  const parts = attr(stamp, "Version") === "1.0"
    ? ["1.0", attr(stamp, "UUID"), attr(stamp, "FechaTimbrado"), attr(stamp, "SelloCFD"), attr(stamp, "NoCertificadoSAT")]
    : ["1.1", attr(stamp, "UUID"), attr(stamp, "FechaTimbrado"), attr(stamp, "RfcProvCertif"), ...(attr(stamp, "Leyenda") ? [attr(stamp, "Leyenda")] : []), attr(stamp, "SelloCFD"), attr(stamp, "NoCertificadoSAT")];
  return `||${parts.join("|")}||`;
}

/** The list of the SAT's bulk download ("Metadata"): which invoices are valid and which were cancelled. */
export function readMetadata(text: string): Map<string, { valid: boolean; cancelled: string }> | null {
  const [head, ...rows] = text.replace(/^\ufeff/, "").split(/\r?\n/);
  const names = head.split("~").map((name) => name.trim().toLowerCase());
  const [uuid, status, date] = ["uuid", "estatus", "fechacancelacion"].map((name) => names.indexOf(name));
  if (uuid < 0 || status < 0) return null;
  const found = new Map<string, { valid: boolean; cancelled: string }>();
  for (const row of rows) {
    const cells = row.split("~");
    if (!/^[\da-f-]{36}$/i.test(cells[uuid]?.trim() ?? "")) continue;
    // The SAT writes 1 or 0 in the bulk list and the words elsewhere.
    found.set(cells[uuid].trim().toUpperCase(), { valid: /^(1|vigente)$/i.test(cells[status]?.trim() ?? ""), cancelled: cells[date]?.trim().slice(0, 10) ?? "" });
  }
  return found;
}
