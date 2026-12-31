import type { Pen } from "../chat/paint";
import { BOLD, type Typesetter } from "../chat/type";
import { both, nameOf } from "./catalog";
import { checkUrl, complements, stampChain, stampOf, type Invoice, type Payment, type Tax } from "./cfdi";
import { KINDS } from "./kinds";
import { attr, kid, kids, type Node } from "./xml";
import { inWords } from "./words";

export interface Look {
  /** Six digits, dark enough for white letters. */
  color: string;
  logo: { width: number; height: number } | null;
  paper: "letter" | "a4";
  /** Written across the top of invoices that no longer count. */
  mark?: string;
}
export type Op = (pen: Pen) => void;
export interface Sheets {
  width: number;
  height: number;
  pages: Op[][];
}
/** Dark squares of a code, one row of runs per line. */
export interface Code {
  size: number;
  runs: [x: number, y: number, width: number][];
}
export interface Tools {
  type: Typesetter;
  code(text: string): Code;
  units: Record<string, string>;
}

const INK = "#17151f";
const QUIET = "#5d596b";
const EDGE = "#d8d5e0";
const M = 36;
const LOW = 34;

const money = (cents: number): string => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const price = (value: number): string => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const count = (value: number): string => value.toLocaleString("en-US", { maximumFractionDigits: 6 });
const day = (date: string): string => date.replace(/^(\d{4})-(\d\d)-(\d\d)/, "$3/$2/$1").replace("T", " ");
const percent = (rate: number): string => `${Number((rate * 100).toFixed(4))} %`;
export const taxName = (tax: Tax): string => `${tax.held ? "Retención " : ""}${tax.tax}${tax.exempt ? " exento" : tax.quota ? ` cuota ${Number(tax.rate.toFixed(6))}` : tax.held && !tax.rate ? "" : ` ${percent(tax.rate)}`}`;
/** The SAT writes its names without accents, and cuts some short. */
const SPELLED: Record<string, string> = { numero: "número", codigo: "código", ubicacion: "ubicación", mercancias: "mercancías", descripcion: "descripción", poliza: "póliza", dimension: "dimensión", clasificacion: "clasificación", operacion: "operación", identificacion: "identificación", configuracion: "configuración", año: "año", telefono: "teléfono", pais: "país", direccion: "dirección", transito: "tránsito", linea: "línea", matricula: "matrícula", vehiculo: "vehículo", aereo: "aéreo", maritimo: "marítimo", regimen: "régimen", periodo: "período", metodo: "método", publico: "público", estacion: "estación", expedicion: "expedición", certificacion: "certificación", declaracion: "declaración", notaria: "notaría", adquisicion: "adquisición", educacion: "educación", institucion: "institución", razon: "razón", credito: "crédito", electronico: "electrónico", autorizacion: "autorización", informacion: "información", tecnico: "técnico", fraccion: "fracción", deposito: "depósito", categoria: "categoría", articulo: "artículo", tipologia: "tipología", dias: "días", telefonos: "teléfonos", num: "número", anio: "año", dist: "distancia", rec: "recorrida", transp: "transporte", internac: "internacional" };
const spell = (word: string): string => {
  const found = SPELLED[word.toLowerCase()];
  return !found ? word : /^[A-Z]/.test(word) ? found[0].toUpperCase() + found.slice(1) : found;
};
/** "FechaHoraSalidaLlegada" as a label: "Fecha hora salida llegada". */
const label = (name: string): string => {
  const words = name.replace(/([a-zà-ÿ\d])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/_/g, " ").split(" ");
  return words.map((word, at) => (at && !/^[A-Z\d]{2,}$/.test(word) ? word.toLowerCase() : word)).map(spell).join(" ");
};
const pale = (color: string): string => `#${[1, 3, 5].map((at) => Math.round(255 - (255 - parseInt(color.slice(at, at + 2), 16)) * 0.1).toString(16).padStart(2, "0")).join("")}`;

interface Style {
  size?: number;
  bold?: boolean;
  color?: string;
  align?: "left" | "right" | "center";
  most?: number;
}
interface Col {
  name: string;
  /** Share of the width that is left, or points when `fixed`. */
  width: number;
  fixed?: boolean;
  align?: "right" | "center";
}
type Value = string | { text: string; note?: string; bold?: boolean };

/** Writes from top to bottom and turns the page when something does not fit. */
class Flow {
  pages: Op[][] = [];
  y = 0;
  readonly width: number;
  readonly height: number;
  readonly room: number;
  constructor(private type: Typesetter, public look: Look, private top: (flow: Flow) => void) {
    [this.width, this.height] = look.paper === "a4" ? [595.28, 841.89] : [612, 792];
    this.room = this.width - M * 2;
    this.turn();
  }
  turn(): void {
    this.pages.push([]);
    this.y = M;
    if (this.pages.length > 1) this.top(this);
  }
  private get bottom() {
    return this.height - LOW - 10;
  }
  /** True when it turned the page to make room. */
  need(height: number): boolean {
    if (this.y + height <= this.bottom) return false;
    this.turn();
    return true;
  }
  put(op: Op): void {
    this.pages.at(-1)!.push(op);
  }
  box(x: number, y: number, width: number, height: number, radius: number, fill: string, edge?: string): void {
    this.put((pen) => pen.box(x, y, width, height, radius, fill, edge));
  }
  lead = (size: number): number => size * 1.32;
  tall(text: string, width: number, { size = 8, bold, most = Infinity }: Style = {}): number {
    return text ? Math.min(most, this.type.lines(text, width / size, bold ? BOLD : 0).length) * this.lead(size) : 0;
  }
  /** Returns the height it took. */
  text(x: number, y: number, width: number, text: string, { size = 8, bold, color = INK, align = "left", most = Infinity }: Style = {}): number {
    if (!text) return 0;
    const lines = this.type.lines(text, width / size, bold ? BOLD : 0).slice(0, most);
    lines.forEach((line, at) => {
      const left = x + (align === "right" ? width - line.width * size : align === "center" ? (width - line.width * size) / 2 : 0);
      const base = y + at * this.lead(size) + size;
      for (const run of line.runs) {
        const from = left + run.x * size;
        this.put((pen) => {
          if (run.kind === "emoji") pen.emoji(from, base, run.text, size);
          else if (run.kind === "drawn") pen.drawn(from, base, run.width * size, run.text, size, run.style, color);
          else pen.text(from, base, run.text, size, run.style, color);
        });
      }
    });
    return lines.length * this.lead(size);
  }
  title(text: string): void {
    this.need(46);
    this.y += 8;
    this.text(M, this.y, this.room, text, { size: 9.5, bold: true, color: this.look.color });
    this.y += 16;
  }
  /** Small labels with their value under them, in equal columns. */
  facts(pairs: [name: string, value: string][], columns = 4, x = M, room = this.room): void {
    const shown = pairs.filter(([, value]) => value);
    const gap = 10;
    const wide = (room - gap * (columns - 1)) / columns;
    for (let at = 0; at < shown.length; at += columns) {
      const row = shown.slice(at, at + columns);
      const tall = Math.max(...row.map(([, value]) => this.tall(value, wide))) + 9;
      this.need(tall + 5);
      row.forEach(([name, value], place) => {
        const left = x + place * (wide + gap);
        this.text(left, this.y, wide, name, { size: 6.5, color: QUIET, most: 1 });
        this.text(left, this.y + 9, wide, value);
      });
      this.y += tall + 5;
    }
  }
  /** A table whose head comes back on every page. */
  table(columns: Col[], rows: Value[][], x = M, room = this.room): void {
    const fixed = columns.reduce((all, one) => all + (one.fixed ? one.width : 0), 0);
    const parts = columns.reduce((all, one) => all + (one.fixed ? 0 : one.width), 0) || 1;
    const wides = columns.map((one) => (one.fixed ? one.width : ((room - fixed) * one.width) / parts));
    const lefts = wides.map((_, at) => x + wides.slice(0, at).reduce((all, one) => all + one, 0));
    const pad = 5;
    const head = () => {
      this.box(x, this.y, room, 17, 4, this.look.color);
      columns.forEach((one, at) => this.text(lefts[at] + pad, this.y + 4, wides[at] - pad * 2, one.name, { size: 7, bold: true, color: "#ffffff", align: one.align, most: 1 }));
      this.y += 19;
    };
    this.need(48);
    head();
    for (const row of rows) {
      const cells = row.map((value) => (typeof value === "string" ? { text: value } : value) as Exclude<Value, string>);
      const lines = (at: number) => {
        const { text, note = "", bold } = cells[at];
        const wide = wides[at] - pad * 2;
        return this.tall(text, wide, { bold }) + this.tall(note, wide, { size: 6.5 });
      };
      const tall = Math.max(...cells.map((_, at) => lines(at))) + 7;
      // A row taller than a page is cut into pieces; every other one stays whole.
      if (tall > this.bottom - M - 60) {
        this.long(cells, columns, lefts, wides, pad, head);
        continue;
      }
      if (this.need(tall)) head();
      cells.forEach(({ text, note = "", bold }, at) => {
        const wide = wides[at] - pad * 2;
        const used = this.text(lefts[at] + pad, this.y + 3, wide, text, { bold, align: columns[at].align });
        this.text(lefts[at] + pad, this.y + 3 + used, wide, note, { size: 6.5, color: QUIET, align: columns[at].align });
      });
      this.y += tall;
      this.box(x, this.y - 0.5, room, 0.5, 0, EDGE);
    }
    this.y += 6;
  }
  private long(cells: Exclude<Value, string>[], columns: Col[], lefts: number[], wides: number[], pad: number, head: () => void): void {
    const lines = cells.map(({ text, note = "", bold }, at) => {
      const cut = (words: string, size: number, style: number) => this.type.lines(words, (wides[at] - pad * 2) / size, style).map((line) => ({ words: line.runs.map((run) => run.text).join(""), size }));
      return [...(text ? cut(text, 8, bold ? BOLD : 0) : []), ...(note ? cut(note, 6.5, 0) : [])];
    });
    const step = this.lead(8);
    for (let n = 0; n < Math.max(...lines.map((one) => one.length)); n++) {
      if (this.need(step + 4)) head();
      lines.forEach((one, at) => {
        if (one[n]) this.text(lefts[at] + pad, this.y + 3, wides[at] - pad * 2 + 1, one[n].words, { size: one[n].size, align: columns[at].align, color: one[n].size < 8 ? QUIET : INK, most: 1 });
      });
      this.y += step;
    }
    this.y += 5;
    this.box(lefts[0], this.y - 0.5, wides.reduce((all, one) => all + one, 0), 0.5, 0, EDGE);
  }
}

const TITLES: Partial<Record<string, string>> = { CartaPorte: "Carta Porte", ComercioExterior: "Comercio exterior", ImpuestosLocales: "Impuestos locales", LeyendasFiscales: "Leyendas fiscales", INE: "INE", EstadoDeCuentaCombustible: "Estado de cuenta de combustible" };

export function draw(root: Node, invoice: Invoice, look: Look, tools: Tools): Sheets {
  const { type } = tools;
  const stamp = stampOf(root);
  const held = invoice.kind === "R";
  const number = [invoice.series, invoice.folio].filter(Boolean).join(" ");
  const name = invoice.kind === "I" && invoice.extras.includes("CartaPorte") ? "Factura con Carta Porte" : invoice.kind === "T" && invoice.extras.includes("CartaPorte") ? "Traslado con Carta Porte" : KINDS[invoice.kind];
  const flow = new Flow(type, look, (next) => {
    next.text(M, next.y, next.room * 0.65, invoice.from.name || invoice.from.rfc, { size: 8, bold: true, most: 1 });
    next.text(M + next.room * 0.35, next.y, next.room * 0.65, `${name} ${number}`.trim(), { size: 8, color: QUIET, align: "right", most: 1 });
    next.y += 20;
  });
  const { room } = flow;

  /* Who and what */
  const top = flow.y;
  let left = M;
  if (look.logo) {
    const scale = Math.min(120 / look.logo.width, 60 / look.logo.height);
    const [wide, tall] = [look.logo.width * scale, look.logo.height * scale];
    flow.put((pen) => void pen.picture("logo", M, top, wide, tall, 0));
    left += wide + 14;
  }
  const side = 196;
  const middle = M + room - side - 16 - left;
  let y = top + flow.text(left, top, middle, invoice.from.name || invoice.from.rfc, { size: 13, bold: true, color: look.color });
  const place = attr(root, "LugarExpedicion", "LugarExpRetenc");
  for (const line of [`RFC ${invoice.from.rfc}`, invoice.regime && `Régimen: ${both("regime", invoice.regime)}`, place && `Lugar de expedición: ${/^\d{5}$/.test(place) ? `C. P. ${place}` : place}`]) {
    if (line) y += flow.text(left, y + 1, middle, line, { color: QUIET }) + 1;
  }
  const right = M + room - side;
  let r = top;
  flow.box(right, r, side, 40, 8, look.color);
  flow.text(right + 12, r + 7, side - 24, name, { size: number ? 9 : 12, bold: true, color: "#ffffff", most: 1 });
  if (number) flow.text(right + 12, r + 19, side - 24, number, { size: 12, bold: true, color: "#ffffff", most: 1 });
  r += 46;
  const facts: [string, string][] = [["Fecha", day(invoice.date)], ["Certificada", day(invoice.stamped)]];
  facts.forEach(([key, value], at) => {
    flow.text(right + (at * side) / 2, r, side / 2 - 4, key, { size: 6.5, color: QUIET });
    flow.text(right + (at * side) / 2, r + 9, side / 2 - 4, value, { size: 7.5 });
  });
  r += 24;
  flow.text(right, r, side, "Folio fiscal (UUID)", { size: 6.5, color: QUIET });
  r += 9 + flow.text(right, r + 9, side, invoice.uuid || "Sin timbre del SAT", { size: 7.5, bold: true, color: invoice.uuid ? INK : "#a5310b" });
  flow.y = Math.max(y, r, look.logo ? top + 60 : 0) + 10;
  if (look.mark) {
    flow.box(M, flow.y, room, 24, 6, "#fbe3dc");
    flow.text(M, flow.y + 6, room, look.mark, { size: 10, bold: true, color: "#a5310b", align: "center", most: 1 });
    flow.y += 32;
  }

  const to = kid(root, "Receptor");
  const person = kid(to, "Nacional") ?? kid(to, "Extranjero");
  const about: [string, string][] = held
    ? [["CURP", attr(person, "CurpR")], ["Domicilio fiscal", attr(person, "DomicilioFiscalR")], ["Registro fiscal", attr(person, "NumRegIdTribR", "NumRegIdTrib")], ["Nacionalidad", attr(to, "NacionalidadR", "Nacionalidad")]]
    : [["Uso del CFDI", both("use", invoice.use)], ["Régimen fiscal", both("regime", attr(to, "RegimenFiscalReceptor"))], ["Domicilio fiscal", attr(to, "DomicilioFiscalReceptor") && `C. P. ${attr(to, "DomicilioFiscalReceptor")}`], ["Registro en su país", [attr(to, "NumRegIdTrib"), attr(to, "ResidenciaFiscal")].filter(Boolean).join(" · ")]];
  const inner = room - 24;
  const shown = about.filter(([, value]) => value);
  const columns = Math.max(2, Math.min(3, shown.length));
  const wide = (inner - 10 * (columns - 1)) / columns;
  const rows = Math.ceil(shown.length / columns);
  const heights = Array.from({ length: rows }, (_, row) => Math.max(...shown.slice(row * columns, (row + 1) * columns).map(([, value]) => flow.tall(value, wide))) + 13);
  const whom = invoice.to.name || invoice.to.rfc;
  const tall = 34 + flow.tall(whom, inner - 130, { size: 10.5, bold: true }) + heights.reduce((all, one) => all + one, 0);
  flow.box(M, flow.y, room, tall, 8, pale(look.color));
  flow.text(M + 12, flow.y + 8, 200, invoice.kind === "N" ? "Empleado" : "Receptor", { size: 6.5, color: QUIET });
  const used = flow.text(M + 12, flow.y + 17, inner - 130, whom, { size: 10.5, bold: true });
  flow.text(M + 12 + inner - 125, flow.y + 18, 125, `RFC ${invoice.to.rfc}`, { size: 9, align: "right" });
  let row = flow.y + 22 + used;
  heights.forEach((high, at) => {
    shown.slice(at * columns, (at + 1) * columns).forEach(([key, value], n) => {
      flow.text(M + 12 + n * (wide + 10), row, wide, key, { size: 6.5, color: QUIET });
      flow.text(M + 12 + n * (wide + 10), row + 9, wide, value);
    });
    row += high;
  });
  flow.y += tall + 10;

  const global = kid(root, "InformacionGlobal");
  const coin = invoice.currency === "XXX" ? "" : invoice.currency;
  const exported = attr(root, "Exportacion");
  flow.facts([
    ["Método de pago", both("method", invoice.method)],
    ["Forma de pago", /^\d\d$/.test(invoice.form) ? both("form", invoice.form) : invoice.form],
    ["Moneda", coin && coin !== "MXN" ? `${coin}, tipo de cambio ${invoice.rate || "sin dato"}` : coin && !held ? "MXN Peso mexicano" : ""],
    ["Condiciones de pago", attr(root, "CondicionesDePago")],
    ["Exportación", exported && exported !== "01" ? both("exported", exported) : ""],
    ["Factura global", global ? `${nameOf("period", attr(global, "Periodicidad"))}, ${nameOf("month", attr(global, "Meses"))} ${attr(global, "Año")}` : ""],
  ]);
  for (const { type: kind, uuids } of invoice.relations) flow.facts([[both("relation", kind), uuids.join("   ")]], 1);

  if (held) holding(flow, root, invoice);
  else if (invoice.kind === "P") invoice.payments.forEach((payment, at) => paying(flow, payment, at, invoice.payments.length));
  else {
    if (invoice.kind === "N") for (const node of complements(root).filter((one) => one.name === "Nomina")) payroll(flow, node, invoice);
    else selling(flow, root, invoice, tools);
    totals(flow, invoice);
  }
  for (const node of complements(root)) {
    if (["TimbreFiscalDigital", "Pagos", "Nomina"].includes(node.name)) continue;
    flow.title(TITLES[node.name] ?? label(node.name));
    dump(flow, node, 0);
  }
  if (stamp) seals(flow, root, stamp, tools);

  const legend = !stamp ? "Sin timbre del SAT: no es un comprobante fiscal" : held ? "Este documento es una representación impresa de un CFDI de retenciones e información de pagos" : `Este documento es una representación impresa de un CFDI ${invoice.version}`;
  flow.pages.forEach((page, at) => {
    const mark = `Página ${at + 1} de ${flow.pages.length}`;
    const base = flow.height - LOW + 8;
    page.push(
      (pen) => pen.box(M, base - 13, room, 0.5, 0, EDGE),
      (pen) => pen.text(M, base, legend, 6.5, 0, QUIET),
      (pen) => pen.text(M + room - type.width(mark) * 6.5, base, mark, 6.5, 0, QUIET),
    );
  });
  return { width: flow.width, height: flow.height, pages: flow.pages };
}

function selling(flow: Flow, root: Node, invoice: Invoice, { units }: Tools): void {
  const nodes = kids(kid(root, "Conceptos"), "Concepto");
  const cut = invoice.lines.some((line) => line.discount);
  const rows = invoice.lines.map((line, at): Value[] => {
    const node = nodes[at];
    const third = kid(node, "ACuentaTerceros");
    const notes = [
      [line.key && `Clave ${line.key}`, line.code && `Código ${line.code}`].filter(Boolean).join(" · "),
      line.taxes.map((tax) => `${taxName(tax)}${tax.exempt ? "" : ` $${money(tax.amount)}`}`).join(" · ") || (line.object && line.object !== "02" ? nameOf("object", line.object) : ""),
      ...kids(node, "InformacionAduanera").map((one) => `Pedimento ${attr(one, "NumeroPedimento", "numero")}`),
      ...kids(node, "CuentaPredial").map((one) => `Cuenta predial ${attr(one, "Numero")}`),
      third ? `A cuenta de ${attr(third, "NombreACuentaTerceros")}, RFC ${attr(third, "RfcACuentaTerceros")}` : "",
      ...kids(node, "Parte").map((one) => `Incluye ${attr(one, "Cantidad")} ${attr(one, "Descripcion")}`),
      // A complement of the line, such as the student of a school.
      ...kids(node, "ComplementoConcepto").flatMap((one) => one.kids.map((extra) => `${label(extra.name)}: ${extra.attrs.filter(([key]) => !/version/i.test(key)).map(([key, value]) => `${label(key)} ${value}`).join(", ")}`)),
    ];
    const unit = line.unitName || units[line.unit] || line.unit;
    return [
      { text: count(line.quantity) },
      { text: unit, note: line.unit && line.unit !== unit ? line.unit : "" },
      { text: line.text, note: notes.filter(Boolean).join("\n") },
      `$${price(line.price)}`,
      ...(cut ? [line.discount ? `$${price(line.discount)}` : ""] : []),
      `$${price(line.amount)}`,
    ];
  });
  flow.table([
    { name: "Cantidad", width: 52, fixed: true, align: "right" },
    { name: "Unidad", width: 66, fixed: true },
    { name: "Descripción", width: 1 },
    { name: "Precio", width: 72, fixed: true, align: "right" },
    ...(cut ? [{ name: "Descuento", width: 64, fixed: true, align: "right" as const }] : []),
    { name: "Importe", width: 76, fixed: true, align: "right" },
  ], rows);
}

function totals(flow: Flow, invoice: Invoice): void {
  if (invoice.currency === "XXX") return;
  const net = invoice.kind === "N";
  const pays = invoice.payroll;
  const rows: [string, number][] = net && pays.length
    ? [["Percepciones", pays.reduce((all, one) => all + one.perceptions, 0)], ["Otros pagos", pays.reduce((all, one) => all + one.others, 0)], ["Deducciones", -pays.reduce((all, one) => all + one.deductions, 0)]]
    : [
        ["Subtotal", invoice.subtotal],
        ["Descuento", -invoice.discount],
        ...invoice.taxes.filter((tax) => !tax.exempt).map((tax): [string, number] => [taxName(tax), tax.held ? -tax.amount : tax.amount]),
        ...invoice.local.map((tax): [string, number] => [`${tax.held ? "Retención " : ""}${tax.name}`, tax.held ? -tax.amount : tax.amount]),
      ];
  // Zero says something in a tax, but not in a discount.
  const shown = rows.filter(([name, amount]) => amount || !["Descuento", "Otros pagos", "Deducciones"].includes(name));
  const wide = 210;
  const x = M + flow.room - wide;
  const tall = shown.length * 13 + 30;
  flow.need(tall + 6);
  const y = flow.y + 2;
  shown.forEach(([name, amount], at) => {
    flow.text(x, y + at * 13, 116, name, { color: QUIET, most: 1 });
    flow.text(x + 110, y + at * 13, 95, `${amount < 0 ? "−" : ""}$${money(Math.abs(amount))}`, { align: "right" });
  });
  const base = y + shown.length * 13 + 2;
  flow.box(x - 8, base, wide + 8, 23, 6, flow.look.color);
  flow.text(x, base + 6, 100, net ? "Neto" : "Total", { size: 10, bold: true, color: "#ffffff" });
  flow.text(x + 50, base + 6, wide - 55, `$${money(invoice.total)} ${invoice.currency}`, { size: 10, bold: true, color: "#ffffff", align: "right" });
  const words = flow.room - wide - 24;
  flow.text(M, base - flow.tall(inWords(invoice.total, invoice.currency), words) - 3 + 23, words, inWords(invoice.total, invoice.currency), { color: QUIET });
  flow.y = base + 31;
}

function paying(flow: Flow, payment: Payment, at: number, total: number): void {
  flow.title(total > 1 ? `Pago ${at + 1} de ${total}` : "Pago");
  flow.facts([
    ["Fecha del pago", day(payment.date).replace(/ (00:00:00|12:00:00)$/, "")],
    ["Forma de pago", both("form", payment.form)],
    ["Monto", `$${money(payment.amount)} ${payment.currency}`],
    ["Tipo de cambio", payment.currency === "MXN" ? "" : String(payment.rate || "")],
    ["Número de operación", payment.operation],
    ["Con letra", inWords(payment.amount, payment.currency)],
  ], 3);
  const amount = (value: number): Value => `$${money(value)}`;
  flow.table([
    { name: "Factura", width: 1.7 },
    { name: "Parc.", width: 32, fixed: true, align: "center" },
    { name: "Moneda", width: 46, fixed: true, align: "center" },
    { name: "Saldo anterior", width: 80, fixed: true, align: "right" },
    { name: "Pagado", width: 80, fixed: true, align: "right" },
    { name: "Queda", width: 80, fixed: true, align: "right" },
  ], payment.docs.map((doc) => [{ text: [doc.series, doc.folio].filter(Boolean).join(" ") || doc.uuid, note: doc.series || doc.folio ? doc.uuid : "", bold: !!(doc.series || doc.folio) }, String(doc.number || ""), doc.currency, amount(doc.before), { text: `$${money(doc.paid)}`, bold: true }, amount(doc.after)]));
  const taxes = payment.taxes.map((tax): [string, string] => [taxName(tax), tax.exempt ? `Base $${money(tax.base)}` : `$${money(tax.amount)}${tax.base ? ` (base $${money(tax.base)})` : ""}`]);
  if (taxes.length) flow.facts(taxes, 4);
}

function payroll(flow: Flow, node: Node, invoice: Invoice): void {
  const to = kid(node, "Receptor");
  const boss = kid(node, "Emisor");
  const slip = invoice.payroll[kidsAt(node, invoice)] ?? invoice.payroll[0];
  const pesos = (text: string) => (text ? `$${price(Number(text))}` : "");
  flow.facts([
    ["Fecha de pago", day(slip.paid)],
    ["Periodo", `${day(slip.from)} al ${day(slip.to)}`],
    ["Días pagados", count(slip.days)],
    ["Tipo de nómina", ({ O: "Ordinaria", E: "Extraordinaria" })[slip.type] ?? slip.type],
    ["Número de empleado", slip.employee],
    ["CURP", slip.curp],
    ["Seguro social", slip.nss],
    ["Puesto", slip.job],
    ["Departamento", slip.department],
    ["Tipo de contrato", nameOf("contract", attr(to, "TipoContrato"))],
    ["Régimen", nameOf("payregime", attr(to, "TipoRegimen"))],
    ["Jornada", nameOf("shift", attr(to, "TipoJornada"))],
    ["Periodicidad", nameOf("payperiod", attr(to, "PeriodicidadPago"))],
    ["Inicio de la relación laboral", day(attr(to, "FechaInicioRelLaboral"))],
    ["Antigüedad", attr(to, "Antigüedad")],
    ["Salario base", pesos(attr(to, "SalarioBaseCotApor"))],
    ["Salario diario integrado", pesos(attr(to, "SalarioDiarioIntegrado"))],
    ["Riesgo del puesto", nameOf("risk", attr(to, "RiesgoPuesto"))],
    ["Banco", nameOf("bank", attr(to, "Banco"))],
    ["Cuenta", attr(to, "CuentaBancaria")],
    ["Registro patronal", attr(boss, "RegistroPatronal")],
    ["Entidad", attr(to, "ClaveEntFed")],
    ["Sindicalizado", attr(to, "Sindicalizado")],
  ], 5);
  const amount = (value: number): Value => (value ? `$${money(value)}` : "");
  const of = (group: string) => slip.items.filter((one) => one.group === group);
  const text = (one: (typeof slip.items)[number]): Value => ({ text: one.text || nameOf(one.group, one.key), note: [`Clave SAT ${one.key}`, one.code && `Código ${one.code}`].filter(Boolean).join(" · ") });
  const earned = [...of("perception"), ...of("other")];
  if (earned.length) flow.table([{ name: "Percepciones y otros pagos", width: 1 }, { name: "Gravado", width: 90, fixed: true, align: "right" }, { name: "Exento", width: 90, fixed: true, align: "right" }, { name: "Importe", width: 90, fixed: true, align: "right" }], earned.map((one) => [text(one), one.group === "other" ? "" : amount(one.taxed), amount(one.exempt), amount(one.taxed + one.exempt)]));
  if (of("deduction").length) flow.table([{ name: "Deducciones", width: 1 }, { name: "Importe", width: 90, fixed: true, align: "right" }], of("deduction").map((one) => [text(one), amount(one.taxed + one.exempt)]));
  const away = kids(kid(node, "Incapacidades"), "Incapacidad");
  if (away.length) flow.facts(away.map((one) => [`Incapacidad: ${nameOf("sick", attr(one, "TipoIncapacidad"))}`, `${attr(one, "DiasIncapacidad")} días ${pesos(attr(one, "ImporteMonetario"))}`.trim()]));
  const over = kids(kid(node, "Percepciones"), "Percepcion").flatMap((one) => kids(one, "HorasExtra"));
  if (over.length) flow.facts(over.map((one) => [`Horas extra ${nameOf("hours", attr(one, "TipoHoras")).toLowerCase()}`, `${attr(one, "HorasExtra")} horas en ${attr(one, "Dias")} días, ${pesos(attr(one, "ImportePagado"))}`]));
}
/** Which of the slips in the file this node is. */
const kidsAt = (node: Node, invoice: Invoice): number => invoice.payroll.findIndex((one) => one.paid === attr(node, "FechaPago") && one.from === attr(node, "FechaInicialPago") && one.type === attr(node, "TipoNomina"));

function holding(flow: Flow, root: Node, invoice: Invoice): void {
  const held = invoice.held!;
  const months = held.from === held.to ? nameOf("month", held.from.padStart(2, "0")) : `${nameOf("month", held.from.padStart(2, "0"))} a ${nameOf("month", held.to.padStart(2, "0")).toLowerCase()}`;
  flow.facts([["Retención", both("retention", held.key)], ["Descripción", held.text], ["Periodo", `${months} de ${held.year}`]], 3);
  flow.facts([["Monto de la operación", `$${money(invoice.total)}`], ["Gravado", `$${money(held.taxed)}`], ["Exento", `$${money(held.exempt)}`], ["Retenido", `$${money(held.items.reduce((all, one) => all + one.amount, 0))}`]]);
  if (held.items.length) flow.table([{ name: "Impuesto", width: 1 }, { name: "Tipo de pago", width: 2 }, { name: "Base", width: 100, fixed: true, align: "right" }, { name: "Retenido", width: 100, fixed: true, align: "right" }], held.items.map((one) => [one.tax || "Sin dato", nameOf("retained", one.kind) || one.kind, `$${money(one.base)}`, `$${money(one.amount)}`]));
}

/** Any other complement, complete: what repeats goes in a table and the rest as labels. */
function dump(flow: Flow, node: Node, depth: number): void {
  const own = node.attrs.filter(([key]) => !/^(version)$/i.test(key));
  if (own.length) flow.facts(own.map(([key, value]) => [label(key), value]), 4);
  if (node.text.trim()) flow.facts([[label(node.name), node.text.trim()]], 1);
  const groups = new Map<string, Node[]>();
  for (const one of node.kids) groups.set(one.name, [...(groups.get(one.name) ?? []), one]);
  for (const [name, all] of groups) {
    const keys = [...new Set(all.flatMap((one) => one.attrs.map(([key]) => key)))];
    if (all.length > 1 && keys.length && keys.length <= 6 && all.every((one) => !one.kids.length && !one.text.trim())) {
      flow.table(keys.map((key) => ({ name: label(key), width: 1 })), all.map((one) => keys.map((key) => attr(one, key))));
      continue;
    }
    all.forEach((one, at) => {
      flow.need(40);
      flow.y += 3;
      flow.text(M, flow.y, flow.room, `${label(name)}${all.length > 1 ? ` ${at + 1}` : ""}`, { size: depth ? 7.5 : 8.5, bold: true, color: depth ? QUIET : INK });
      flow.y += 13;
      dump(flow, one, depth + 1);
    });
  }
}

function seals(flow: Flow, root: Node, stamp: Node, { code }: Tools): void {
  const codes = [checkUrl(root)];
  const load = complements(root).find((one) => one.name === "CartaPorte");
  const id = attr(load, "IdCCP");
  if (id) {
    // Waybills carry a second code, for the inspector on the road.
    const start = kids(kid(load, "Ubicaciones"), "Ubicacion").find((one) => attr(one, "TipoUbicacion") === "Origen");
    codes.push(`https://verificacfdi.facturaelectronica.sat.gob.mx/verificaccp/default.aspx?IdCCP=${id}&FechaOrig=${attr(start, "FechaHoraSalidaLlegada")}&FechaTimb=${attr(stamp, "FechaTimbrado")}`);
  }
  // The rules ask for at least 2.75 cm on each side.
  const side = 92;
  const x = M + side + 14;
  const room = flow.room - side - 14;
  const parts: [string, string][] = [
    ["Sello digital del CFDI", attr(root, "Sello") || attr(stamp, "SelloCFD")],
    ["Sello digital del SAT", attr(stamp, "SelloSAT")],
    ["Cadena original del complemento de certificación digital del SAT", stampChain(stamp)],
  ];
  const size = 5.4;
  const tall = parts.reduce((all, [, value]) => all + 10 + flow.tall(value, room, { size }), 22);
  const wide = Math.max(tall, codes.length * (side + 14));
  flow.y += 6;
  flow.need(wide + 4);
  // Seals stay at the foot of the page when there is room, as in any printed invoice.
  const y = Math.max(flow.y, flow.height - LOW - 16 - wide);
  codes.forEach((url, at) => {
    const top = y + at * (side + 14);
    const { size: modules, runs } = code(url);
    const step = side / modules;
    for (const [left, row, width] of runs) flow.box(M + left * step, top + row * step, width * step, step, 0, INK);
    flow.put((pen) => pen.link(M, top, side, side, url));
    if (codes.length > 1) flow.text(M, top + side + 1, side, at ? "Verificar Carta Porte" : "Verificar CFDI", { size: 6.5, color: QUIET, align: "center" });
  });
  let down = y;
  for (const [name, value] of parts) {
    flow.text(x, down, room, name, { size: 6.5, bold: true });
    down += 9;
    down += flow.text(x, down, room, value, { size, color: QUIET }) + 1;
  }
  const third = room / 3;
  ([["Certificado del emisor", attr(root, "NoCertificado", "NumCert")], ["Certificado del SAT", attr(stamp, "NoCertificadoSAT")], ["RFC de quien certificó", attr(stamp, "RfcProvCertif")]] as [string, string][]).forEach(([key, value], at) => {
    flow.text(x + at * third, down + 1, third - 6, key, { size: 6, color: QUIET });
    flow.text(x + at * third, down + 9, third - 6, value, { size: 6.5 });
  });
  flow.y = y + wide;
}
