/**
 * Invented invoices for the tests. No person, company, RFC or seal here is
 * real; the repository is public, so real ones must never be added.
 */
export const ME = { rfc: "CAF210315AB1", name: "CAFETERÍA LA PRUEBA", regime: "601", zip: "44100" };
export const SHOP = { rfc: "PIN190820CD2", name: "PAPELES INVENTADOS & HIJOS", regime: "601", zip: "03100" };
export const ANA = { rfc: "EAFA900101EF3", name: "ANA EJEMPLO FICTICIO", regime: "612", zip: "64000" };
type Who = typeof ME;

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const node = (name: string, attrs: Record<string, string | number | undefined>, inside = "") => {
  const list = Object.entries(attrs).filter(([, value]) => value !== undefined).map(([key, value]) => ` ${key}="${escape(String(value))}"`).join("");
  return inside ? `<${name}${list}>${inside}</${name}>` : `<${name}${list}/>`;
};
const two = (value: number) => (Math.round(value * 100) / 100).toFixed(2);
export const uuid = (n: number) => `0A1B2C3D-1111-4222-8333-${n.toString(16).toUpperCase().padStart(12, "0")}`;
/** Looks like a seal and is only letters. */
const seal = (n: number) => Array.from({ length: 342 }, (_, at) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"[(at * 37 + n * 11 + at * at) % 64]).join("") + "==";
const stamp = (n: number, date: string) =>
  node("tfd:TimbreFiscalDigital", { "xmlns:tfd": "http://www.sat.gob.mx/TimbreFiscalDigital", Version: "1.1", UUID: uuid(n).toLowerCase(), FechaTimbrado: date, RfcProvCertif: "PAC010101AAA", SelloCFD: seal(n), NoCertificadoSAT: "00001000000500000001", SelloSAT: seal(n + 7) });

export interface Item {
  text: string;
  quantity?: number;
  price: number;
  discount?: number;
  /** VAT: 0.16, 0.08, 0, "exempt" or "none". */
  vat?: number | "exempt" | "none";
  heldIsr?: number;
  heldVat?: number;
}
export interface Made {
  n: number;
  kind?: "I" | "E" | "T";
  date?: string;
  series?: string;
  folio?: string;
  from?: Who;
  to?: Who;
  items: Item[];
  method?: string;
  form?: string;
  currency?: string;
  rate?: number;
  use?: string;
  relation?: [type: string, ...uuids: string[]];
  local?: number;
  /** Written instead of the right one. */
  total?: number;
  extra?: string;
  addenda?: string;
  stamped?: boolean;
}
export function invoice({ n, kind = "I", date = "2026-11-10T10:20:30", series = "A", folio = String(1000 + n), from = ME, to = SHOP, items, method = "PUE", form = "03", currency = "MXN", rate, use = "G03", relation, local = 0, total, extra = "", addenda = "", stamped = true }: Made): string {
  const sums = { sub: 0, cut: 0, isr: 0, heldVat: 0 };
  const rates = new Map<string, { base: number; tax: number }>();
  const lines = items.map(({ text, quantity = 1, price, discount = 0, vat = 0.16, heldIsr = 0, heldVat = 0 }) => {
    const amount = quantity * price;
    const base = amount - discount;
    sums.sub += amount;
    sums.cut += discount;
    sums.isr += base * heldIsr;
    sums.heldVat += base * heldVat;
    if (vat !== "none") {
      const one = rates.get(String(vat)) ?? { base: 0, tax: 0 };
      one.base += base;
      one.tax += vat === "exempt" ? 0 : base * vat;
      rates.set(String(vat), one);
    }
    const added = vat === "none" ? "" : node("cfdi:Traslados", {}, node("cfdi:Traslado", { Base: two(base), Impuesto: "002", ...(vat === "exempt" ? { TipoFactor: "Exento" } : { TipoFactor: "Tasa", TasaOCuota: vat.toFixed(6), Importe: two(base * vat) }) }));
    const held = [heldIsr && node("cfdi:Retencion", { Base: two(base), Impuesto: "001", TipoFactor: "Tasa", TasaOCuota: heldIsr.toFixed(6), Importe: two(base * heldIsr) }), heldVat && node("cfdi:Retencion", { Base: two(base), Impuesto: "002", TipoFactor: "Tasa", TasaOCuota: heldVat.toFixed(6), Importe: two(base * heldVat) })].filter(Boolean).join("");
    return node("cfdi:Concepto", { ClaveProdServ: "50201706", Cantidad: quantity, ClaveUnidad: "H87", Descripcion: text, ValorUnitario: two(price), Importe: two(amount), Descuento: discount ? two(discount) : undefined, ObjetoImp: vat === "none" ? "01" : "02" }, added || held ? node("cfdi:Impuestos", {}, added + (held && node("cfdi:Retenciones", {}, held))) : "");
  });
  const tax = [...rates.values()].reduce((all, one) => all + one.tax, 0);
  const taxes = rates.size
    ? node("cfdi:Impuestos", { TotalImpuestosTrasladados: two(tax), TotalImpuestosRetenidos: sums.isr + sums.heldVat ? two(sums.isr + sums.heldVat) : undefined },
        (sums.isr + sums.heldVat ? node("cfdi:Retenciones", {}, (sums.isr ? node("cfdi:Retencion", { Impuesto: "001", Importe: two(sums.isr) }) : "") + (sums.heldVat ? node("cfdi:Retencion", { Impuesto: "002", Importe: two(sums.heldVat) }) : "")) : "")
        + node("cfdi:Traslados", {}, [...rates].map(([key, one]) => node("cfdi:Traslado", { Base: two(one.base), Impuesto: "002", ...(key === "exempt" ? { TipoFactor: "Exento" } : { TipoFactor: "Tasa", TasaOCuota: Number(key).toFixed(6), Importe: two(one.tax) }) })).join("")))
    : "";
  const locals = local ? node("implocal:ImpuestosLocales", { "xmlns:implocal": "http://www.sat.gob.mx/implocal", version: "1.0", TotaldeRetenciones: "0.00", TotaldeTraslados: two(local) }, node("implocal:TrasladosLocales", { ImpLocTrasladado: "ISH", TasadeTraslado: "3.00", Importe: two(local) })) : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n` + node("cfdi:Comprobante", {
    "xmlns:cfdi": "http://www.sat.gob.mx/cfd/4", Version: "4.0", Serie: series, Folio: folio, Fecha: date, Sello: seal(n), FormaPago: form, NoCertificado: "00001000000400000002", SubTotal: two(sums.sub), Descuento: sums.cut ? two(sums.cut) : undefined, Moneda: currency, TipoCambio: rate, Total: two(total ?? sums.sub - sums.cut + tax - sums.isr - sums.heldVat + local), TipoDeComprobante: kind, Exportacion: "01", MetodoPago: method, LugarExpedicion: from.zip,
  }, (relation ? node("cfdi:CfdiRelacionados", { TipoRelacion: relation[0] }, relation.slice(1).map((one) => node("cfdi:CfdiRelacionado", { UUID: one })).join("")) : "")
    + node("cfdi:Emisor", { Rfc: from.rfc, Nombre: from.name, RegimenFiscal: from.regime })
    + node("cfdi:Receptor", { Rfc: to.rfc, Nombre: to.name, DomicilioFiscalReceptor: to.zip, RegimenFiscalReceptor: to.regime, UsoCFDI: use })
    + node("cfdi:Conceptos", {}, lines.join("")) + taxes
    + (stamped || locals || extra ? node("cfdi:Complemento", {}, locals + extra + (stamped ? stamp(n, date) : "")) : "")
    + (addenda && node("cfdi:Addenda", {}, addenda)));
}

export interface PaidDoc {
  uuid: string;
  folio?: string;
  number: number;
  before: number;
  paid: number;
  currency?: string;
  equal?: number;
}
/** A payment with VAT at 16 %. Version 1.0 of the complement leaves the taxes out. */
export function payment({ n, date = "2026-12-05T12:00:00", from = ME, to = SHOP, docs, old, currency = "MXN", rate, relation }: { n: number; date?: string; from?: Who; to?: Who; docs: PaidDoc[]; old?: boolean; currency?: string; rate?: number; relation?: [string, string] }): string {
  const amount = docs.reduce((all, doc) => all + doc.paid / (doc.equal ?? 1), 0);
  const base = amount / 1.16;
  const p = old ? "pago10" : "pago20";
  const list = docs.map((doc) => node(`${p}:DoctoRelacionado`, {
    IdDocumento: doc.uuid.toLowerCase(), Serie: "A", Folio: doc.folio, MonedaDR: doc.currency ?? "MXN", ...(old ? { MetodoDePagoDR: "PPD" } : { EquivalenciaDR: doc.equal ?? 1, ObjetoImpDR: "02" }), NumParcialidad: doc.number, ImpSaldoAnt: two(doc.before), ImpPagado: two(doc.paid), ImpSaldoInsoluto: two(doc.before - doc.paid),
  }, old ? "" : node(`${p}:ImpuestosDR`, {}, node(`${p}:TrasladosDR`, {}, node(`${p}:TrasladoDR`, { BaseDR: two(doc.paid / 1.16), ImpuestoDR: "002", TipoFactorDR: "Tasa", TasaOCuotaDR: "0.160000", ImporteDR: two(doc.paid - doc.paid / 1.16) })))));
  const pay = node(`${p}:Pago`, { FechaPago: date, FormaDePagoP: "03", MonedaP: currency, TipoCambioP: rate ?? (old ? undefined : 1), Monto: two(amount), NumOperacion: "778899" }, list.join("") + (old ? "" : node(`${p}:ImpuestosP`, {}, node(`${p}:TrasladosP`, {}, node(`${p}:TrasladoP`, { BaseP: two(base), ImpuestoP: "002", TipoFactorP: "Tasa", TasaOCuotaP: "0.160000", ImporteP: two(amount - base) })))));
  return node("cfdi:Comprobante", { "xmlns:cfdi": old ? "http://www.sat.gob.mx/cfd/3" : "http://www.sat.gob.mx/cfd/4", Version: old ? "3.3" : "4.0", Serie: "P", Folio: 500 + n, Fecha: date, Sello: seal(n), NoCertificado: "00001000000400000002", SubTotal: "0", Moneda: "XXX", Total: "0", TipoDeComprobante: "P", Exportacion: "01", LugarExpedicion: from.zip },
    (relation ? node("cfdi:CfdiRelacionados", { TipoRelacion: relation[0] }, node("cfdi:CfdiRelacionado", { UUID: relation[1] })) : "")
    + node("cfdi:Emisor", { Rfc: from.rfc, Nombre: from.name, RegimenFiscal: from.regime }) + node("cfdi:Receptor", { Rfc: to.rfc, Nombre: to.name, DomicilioFiscalReceptor: to.zip, RegimenFiscalReceptor: to.regime, UsoCFDI: "CP01" })
    + node("cfdi:Conceptos", {}, node("cfdi:Concepto", { ClaveProdServ: "84111506", Cantidad: 1, ClaveUnidad: "ACT", Descripcion: "Pago", ValorUnitario: 0, Importe: 0, ObjetoImp: "01" }))
    + node("cfdi:Complemento", {}, node(`${p}:Pagos`, { [`xmlns:${p}`]: "http://www.sat.gob.mx/Pagos", Version: old ? "1.0" : "2.0" }, (old ? "" : node(`${p}:Totales`, { MontoTotalPagos: two(amount) })) + pay) + stamp(n, date)));
}

export function payslip(n: number, date = "2026-11-15"): string {
  const inside = node("nomina12:Nomina", { "xmlns:nomina12": "http://www.sat.gob.mx/nomina12", Version: "1.2", TipoNomina: "O", FechaPago: date, FechaInicialPago: `${date.slice(0, 8)}01`, FechaFinalPago: date, NumDiasPagados: "15.000", TotalPercepciones: "8500.00", TotalDeducciones: "1020.35", TotalOtrosPagos: "0.00" },
    node("nomina12:Emisor", { RegistroPatronal: "Z1234567890" })
    + node("nomina12:Receptor", { Curp: "EAFA900101MJCJCN09", NumSeguridadSocial: "00000000000", FechaInicioRelLaboral: "2022-02-01", Antigüedad: "P249W", TipoContrato: "01", TipoJornada: "01", TipoRegimen: "02", NumEmpleado: "17", Departamento: "Barra", Puesto: "Barista", RiesgoPuesto: "1", PeriodicidadPago: "04", Banco: "012", SalarioBaseCotApor: "566.66", SalarioDiarioIntegrado: "594.11", ClaveEntFed: "JAL" })
    + node("nomina12:Percepciones", { TotalSueldos: "8500.00", TotalGravado: "8000.00", TotalExento: "500.00" }, node("nomina12:Percepcion", { TipoPercepcion: "001", Clave: "P01", Concepto: "Sueldo", ImporteGravado: "8000.00", ImporteExento: "0.00" }) + node("nomina12:Percepcion", { TipoPercepcion: "029", Clave: "P29", Concepto: "Vales de despensa", ImporteGravado: "0.00", ImporteExento: "500.00" }))
    + node("nomina12:Deducciones", { TotalOtrasDeducciones: "220.35", TotalImpuestosRetenidos: "800.00" }, node("nomina12:Deduccion", { TipoDeduccion: "001", Clave: "D01", Concepto: "IMSS", Importe: "220.35" }) + node("nomina12:Deduccion", { TipoDeduccion: "002", Clave: "D02", Concepto: "ISR", Importe: "800.00" })));
  return node("cfdi:Comprobante", { "xmlns:cfdi": "http://www.sat.gob.mx/cfd/4", Version: "4.0", Serie: "N", Folio: n, Fecha: `${date}T18:00:00`, Sello: seal(n), NoCertificado: "00001000000400000002", SubTotal: "8500.00", Descuento: "1020.35", Moneda: "MXN", Total: "7479.65", TipoDeComprobante: "N", Exportacion: "01", MetodoPago: "PUE", LugarExpedicion: ME.zip },
    node("cfdi:Emisor", { Rfc: ME.rfc, Nombre: ME.name, RegimenFiscal: ME.regime }) + node("cfdi:Receptor", { Rfc: ANA.rfc, Nombre: ANA.name, DomicilioFiscalReceptor: ANA.zip, RegimenFiscalReceptor: "605", UsoCFDI: "CN01" })
    + node("cfdi:Conceptos", {}, node("cfdi:Concepto", { ClaveProdServ: "84111505", Cantidad: 1, ClaveUnidad: "ACT", Descripcion: "Pago de nómina", ValorUnitario: "8500.00", Importe: "8500.00", Descuento: "1020.35", ObjetoImp: "01" }))
    + node("cfdi:Complemento", {}, inside + stamp(n, `${date}T18:01:00`)));
}

export const withholding = (n: number): string =>
  node("retenciones:Retenciones", { "xmlns:retenciones": "http://www.sat.gob.mx/esquemas/retencionpago/2", Version: "2.0", FolioInt: "R-9", Sello: seal(n), NoCertificado: "00001000000400000002", FechaExp: "2026-11-30T09:00:00", LugarExpRetenc: "03100", CveRetenc: "26" },
    node("retenciones:Emisor", { RfcE: "PLA200101GH4", NomDenRazSocE: "PLATAFORMA DE PRUEBA", RegimenFiscalE: "601" })
    + node("retenciones:Receptor", { NacionalidadR: "Nacional" }, node("retenciones:Nacional", { RfcR: ME.rfc, NomDenRazSocR: ME.name, DomicilioFiscalR: ME.zip }))
    + node("retenciones:Periodo", { MesIni: "11", MesFin: "11", Ejercicio: "2026" })
    + node("retenciones:Totales", { MontoTotOperacion: "20000.00", MontoTotGrav: "20000.00", MontoTotExent: "0.00", MontoTotRet: "2100.00" }, node("retenciones:ImpRetenidos", { BaseRet: "20000.00", ImpuestoRet: "001", MontoRet: "500.00", TipoPagoRet: "04" }) + node("retenciones:ImpRetenidos", { BaseRet: "20000.00", ImpuestoRet: "002", MontoRet: "1600.00", TipoPagoRet: "01" }))
    + node("retenciones:Complemento", {}, stamp(n, "2026-11-30T09:01:00")));

/** Version 3.2, with its small letters and its names instead of codes. */
export const vintage = (n: number): string =>
  `<?xml version="1.0" encoding="utf-8"?><cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/3" version="3.2" serie="B" folio="77" fecha="2016-05-03T11:00:00" sello="${seal(n)}" formaDePago="PAGO EN UNA SOLA EXHIBICION" noCertificado="00001000000300000003" subTotal="1000.00" descuento="0.00" Moneda="Pesos" total="1160.00" metodoDePago="03" tipoDeComprobante="ingreso" LugarExpedicion="Guadalajara, Jalisco"><cfdi:Emisor rfc="${ME.rfc}" nombre="CAFETER&#205;A LA PRUEBA"><cfdi:RegimenFiscal Regimen="General de Ley"/></cfdi:Emisor><cfdi:Receptor rfc="${SHOP.rfc}" nombre="PAPELES INVENTADOS &amp; HIJOS"/><cfdi:Conceptos><cfdi:Concepto cantidad="10" unidad="pieza" descripcion="Caf&#233; en grano" valorUnitario="100.00" importe="1000.00"/></cfdi:Conceptos><cfdi:Impuestos totalImpuestosTrasladados="160.00"><cfdi:Traslados><cfdi:Traslado impuesto="IVA" tasa="16.00" importe="160.00"/></cfdi:Traslados></cfdi:Impuestos><cfdi:Complemento>${stamp(n, "2016-05-03T11:01:00")}</cfdi:Complemento></cfdi:Comprobante>`;

export const waybill = `<cartaporte31:CartaPorte xmlns:cartaporte31="http://www.sat.gob.mx/CartaPorte31" Version="3.1" IdCCP="CCC0A1B2-1111-4222-8333-ABCDEF012345" TranspInternac="No" TotalDistRec="535"><cartaporte31:Ubicaciones><cartaporte31:Ubicacion TipoUbicacion="Origen" IDUbicacion="OR000001" RFCRemitenteDestinatario="${ME.rfc}" FechaHoraSalidaLlegada="2026-11-20T06:00:00"><cartaporte31:Domicilio Calle="Calle Inventada" NumeroExterior="1" Estado="JAL" Pais="MEX" CodigoPostal="44100"/></cartaporte31:Ubicacion><cartaporte31:Ubicacion TipoUbicacion="Destino" IDUbicacion="DE000001" RFCRemitenteDestinatario="${SHOP.rfc}" FechaHoraSalidaLlegada="2026-11-20T14:00:00" DistanciaRecorrida="535"><cartaporte31:Domicilio Calle="Avenida Ficticia" NumeroExterior="22" Estado="CMX" Pais="MEX" CodigoPostal="03100"/></cartaporte31:Ubicacion></cartaporte31:Ubicaciones><cartaporte31:Mercancias PesoBrutoTotal="120" UnidadPeso="KGM" NumTotalMercancias="2"><cartaporte31:Mercancia BienesTransp="50201706" Descripcion="Café en grano" Cantidad="100" ClaveUnidad="KGM" PesoEnKg="100"/><cartaporte31:Mercancia BienesTransp="24112400" Descripcion="Cajas de cartón" Cantidad="20" ClaveUnidad="H87" PesoEnKg="20"/><cartaporte31:Autotransporte PermSCT="TPAF01" NumPermisoSCT="PRUEBA"><cartaporte31:IdentificacionVehicular ConfigVehicular="C2" PesoBrutoVehicular="8" PlacaVM="ABC1234" AnioModeloVM="2020"/><cartaporte31:Seguros AseguraRespCivil="Seguros de Prueba" PolizaRespCivil="123"/></cartaporte31:Autotransporte></cartaporte31:Mercancias><cartaporte31:FiguraTransporte><cartaporte31:TiposFigura TipoFigura="01" RFCFigura="${ANA.rfc}" NumLicencia="LIC000001" NombreFigura="${ANA.name}"/></cartaporte31:FiguraTransporte></cartaporte31:CartaPorte>`;

/** A small business in two months, with a bit of everything. */
export function pile(): Record<string, string> {
  const coffee: Item[] = [{ text: "Café de altura, bolsa de 1 kg", quantity: 40, price: 310 }, { text: "Taza de cerámica", quantity: 12, price: 145.5, discount: 146 }];
  return {
    "A-1001.xml": invoice({ n: 1, items: coffee }),
    "A-1002.xml": invoice({ n: 2, items: [{ text: "Servicio de café para evento", price: 10000 }], method: "PPD", form: "99", date: "2026-11-12T09:00:00" }),
    "A-1002 copia.xml": invoice({ n: 2, items: [{ text: "Servicio de café para evento", price: 10000 }], method: "PPD", form: "99", date: "2026-11-12T09:00:00" }),
    "P-503.xml": payment({ n: 3, docs: [{ uuid: uuid(2), folio: "1002", number: 1, before: 11600, paid: 5800 }] }),
    "A-1004.xml": invoice({ n: 4, items: [{ text: "Renta de máquina de espresso", price: 8000 }], method: "PPD", form: "99", to: ANA, date: "2026-12-01T09:00:00" }),
    "NC-1005.xml": invoice({ n: 5, kind: "E", series: "NC", items: [{ text: "Devolución de 5 bolsas de café", price: 1550 }], relation: ["01", uuid(1)], use: "G02", date: "2026-11-20T09:00:00" }),
    "compra-6.xml": invoice({ n: 6, series: "F", from: SHOP, to: ME, items: [{ text: "Vasos biodegradables, caja con 1,000", quantity: 6, price: 890 }, { text: "Servilletas", quantity: 10, price: 52, vat: 0.16 }] }),
    "compra-7.xml": invoice({ n: 7, series: "F", from: SHOP, to: ME, items: [{ text: "Leche entera, litro", quantity: 200, price: 24, vat: 0 }, { text: "Libro de barismo", price: 480, vat: "exempt" }], form: "01", date: "2026-12-08T08:00:00" }),
    "honorarios-8.xml": invoice({ n: 8, series: "H", from: ANA, to: ME, items: [{ text: "Asesoría contable de noviembre", price: 6000, heldIsr: 0.1, heldVat: 0.106667 }], date: "2026-11-28T17:00:00" }),
    "importe-9.xml": invoice({ n: 9, series: "U", from: SHOP, to: ME, items: [{ text: "Suscripción anual de software", price: 120 }], currency: "USD", rate: 18.25, method: "PPD", form: "99", date: "2026-12-10T10:00:00" }),
    "vieja-10.xml": invoice({ n: 10, items: [{ text: "Curso de barismo", price: 3000 }], date: "2026-12-11T10:00:00" }),
    "nueva-11.xml": invoice({ n: 11, items: [{ text: "Curso de barismo", price: 3200 }], date: "2026-12-12T10:00:00", relation: ["04", uuid(10)] }),
    "nomina-12.xml": payslip(12),
    "retencion-13.xml": withholding(13),
    "porte-14.xml": invoice({ n: 14, series: "CP", items: [{ text: "Entrega de café a la Ciudad de México", price: 4500 }], extra: waybill, date: "2026-11-20T05:30:00" }),
    "hotel-15.xml": invoice({ n: 15, series: "HT", from: SHOP, to: ME, items: [{ text: "Hospedaje, 2 noches", quantity: 2, price: 1200 }], local: 72, form: "04", date: "2026-12-03T12:00:00" }),
    "larga-16.xml": invoice({ n: 16, items: Array.from({ length: 90 }, (_, at) => ({ text: `Producto de prueba número ${at + 1}${at % 7 ? "" : ", con una descripción larga para comprobar que el texto baja de renglón sin encimarse con las cantidades"}`, quantity: 1 + (at % 5), price: 12.35 + at })), date: "2026-12-15T12:00:00" }),
    "2016-17.xml": vintage(17),
  };
}
