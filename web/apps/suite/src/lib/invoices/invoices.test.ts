import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { readFileSync } from "node:fs";
import { readFace, trimFace, Typesetter } from "../chat/type";
import { arrange, flowOf, peopleOf, type Entry } from "./books";
import { cents, checkUrl, readInvoice, readMetadata, stampChain, stampOf } from "./cfdi";
import { excelOf, sheetsOf } from "./excel";
import { nameFiles } from "./names";
import { draw } from "./page";
import { ANA, invoice, ME, payment, payslip, pile, SHOP, uuid, vintage, waybill, withholding } from "./samples";
import { inWords } from "./words";
import { attr, kid, parseXml, readText } from "./xml";

const read = (xml: string) => readInvoice(parseXml(xml))!;
const books = (files: string[], status?: Parameters<typeof arrange>[2]) => arrange(files.map((xml, id) => ({ id, file: `${id}.xml`, invoice: read(xml) })), ME.rfc, status);
const ids = (entry: Entry) => entry.notices.map(({ id }) => id);
const job = (n: number, price: number, more = {}) => invoice({ n, items: [{ text: "Trabajo", price }], ...more });
const later = { method: "PPD", form: "99" };

describe("xml", () => {
  it("reads entities, comments and CDATA", () => {
    const root = parseXml(`\ufeff<?xml version="1.0"?><!-- <no/> --><a:b x="1 &amp; 2" y='"' z="&#xE1;&#10;b"><c><![CDATA[<d>]]></c></a:b>`);
    expect([root.name, attr(root, "X"), attr(root, "y"), attr(root, "z"), root.kids[0].text]).toEqual(["b", "1 & 2", '"', "á\nb".trim(), "<d>"]);
  });
  it("refuses half a file", () => {
    const whole = job(1, 100);
    for (const part of [0.3, 0.6, 0.95]) expect(() => parseXml(whole.slice(0, whole.length * part))).toThrow();
    expect(() => parseXml("<a><b></a></b>")).toThrow();
  });
  it("reads old files that are not UTF-8", () => expect(readText(Uint8Array.of(67, 65, 70, 201))).toBe("CAFÉ"));
});

describe("reading", () => {
  it("reads version 4.0", () => {
    const one = read(invoice({ n: 1, items: [{ text: "Uno", quantity: 2, price: 100.5, discount: 1 }, { text: "Dos", price: 50, vat: "exempt" }], local: 3 }));
    expect(one).toMatchObject({ kind: "I", uuid: uuid(1), subtotal: 25100, discount: 100, total: 28500, currency: "MXN", rate: 1, method: "PUE", form: "03", local: [{ name: "ISH", amount: 300 }] });
    expect(one.taxes).toMatchObject([{ tax: "IVA", rate: 0.16, base: 20000, amount: 3200 }, { exempt: true, base: 5000, amount: 0 }]);
  });
  it("reads version 3.2", () => {
    expect(read(vintage(1))).toMatchObject({ kind: "I", version: "3.2", from: { name: ME.name }, to: { name: SHOP.name }, total: 116000, currency: "MXN", regime: "General de Ley", form: "03", taxes: [{ tax: "IVA", rate: 0.16, base: 100000, amount: 16000 }], lines: [{ text: "Café en grano", quantity: 10, unitName: "pieza" }] });
  });
  it("ignores what the sender adds for itself", () => {
    const one = read(job(1, 100, { addenda: `<cfdi:Impuestos><cfdi:Traslados><cfdi:Traslado Impuesto="002" Importe="999"/></cfdi:Traslados></cfdi:Impuestos>` }));
    expect(one.taxes).toHaveLength(1);
  });
  it("reads payments, payroll and withholdings", () => {
    const [pay] = read(payment({ n: 3, docs: [{ uuid: uuid(2), number: 1, before: 11600, paid: 5800 }] })).payments;
    expect(pay).toMatchObject({ amount: 580000, rate: 1, silent: false, docs: [{ uuid: uuid(2), after: 580000 }], taxes: [{ tax: "IVA", amount: 80000 }] });
    expect(read(payslip(4)).payroll[0]).toMatchObject({ perceptions: 850000, deductions: 102035, isr: 80000, days: 15 });
    expect(read(withholding(5))).toMatchObject({ kind: "R", from: { rfc: "PLA200101GH4" }, to: { rfc: ME.rfc }, total: 2000000, held: { key: "26", items: [{ tax: "ISR", amount: 50000 }, { tax: "IVA", amount: 160000 }] } });
  });
  it("is not fooled by another XML", () => {
    expect(readInvoice(parseXml("<svg/>"))).toBeNull();
    expect(readInvoice(parseXml("<Retenciones/>"))).toBeNull();
  });
  it("rounds to cents without surprises", () => expect([1.005, 0.285, 1e-7, -2.675].map(cents)).toEqual([101, 29, 0, -268]));
  it("writes the address of the SAT and the chain of the stamp", () => {
    const root = parseXml(job(1, 100, { to: { ...SHOP, rfc: "A&B010101AB1" } }));
    const url = new URL(checkUrl(root));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ id: uuid(1).toLowerCase(), re: ME.rfc, rr: "A&B010101AB1", tt: "116.00", fe: attr(root, "Sello").slice(-8) });
    expect(stampChain(stampOf(root)!)).toMatch(/^\|\|1\.1\|0a1b2c3d-[\w-]+\|2026-11-10T10:20:30\|PAC010101AAA\|[^|]+\|00001000000500000001\|\|$/);
  });
  it("reads the SAT's own list", () => {
    const list = readMetadata(`Uuid~RfcEmisor~NombreEmisor~RfcReceptor~NombreReceptor~RfcPac~FechaEmision~FechaCertificacionSat~Monto~EfectoComprobante~Estatus~FechaCancelacion\r\n${uuid(1)}~A~B~C~D~E~F~G~1~I~0~2026-12-02 10:00:00\r\n${uuid(2)}~A~B~C~D~E~F~G~1~I~1~`)!;
    expect(list.get(uuid(1))).toEqual({ valid: false, cancelled: "2026-12-02" });
    expect(list.get(uuid(2))!.valid).toBe(true);
    expect(readMetadata("hola")).toBeNull();
  });
});

describe("books", () => {
  it("knows whose they are", () => {
    expect(peopleOf(Object.values(pile()).map(read))[0]).toMatchObject({ rfc: ME.rfc, name: ME.name });
    expect(peopleOf([read(job(1, 1, { to: { ...SHOP, rfc: "XAXX010101000" } }))]).map((one) => one.rfc)).toEqual([ME.rfc]);
  });
  it("counts a repeated invoice once", () => {
    const { entries, repeated } = books([job(1, 100), job(1, 100)]);
    expect([entries.length, repeated.length]).toEqual([1, 1]);
  });
  it("follows what is owed", () => {
    const bill = job(2, 10000, later);
    const first = payment({ n: 3, docs: [{ uuid: uuid(2), number: 1, before: 11600, paid: 5800 }] });
    const second = payment({ n: 4, docs: [{ uuid: uuid(2), number: 2, before: 5800, paid: 5000 }] });
    expect(books([bill]).entries[0]).toMatchObject({ owed: 1160000, notices: [{ id: "payMissing" }] });
    // In any order.
    expect(books([second, bill, first]).entries[1]).toMatchObject({ owed: 80000, paid: 1080000, notices: [] });
    expect(books([bill, second]).entries[0]).toMatchObject({ owed: 80000, notices: [{ id: "payGap", values: ["2", "1"] }] });
    expect(books([job(1, 100)]).entries[0].owed).toBeNull();
    expect(ids(books([first]).entries[0])).toEqual(["payNoInvoice"]);
  });
  it("lowers what is owed with a credit note", () => {
    const credit = job(5, 1000, { kind: "E", relation: ["01", uuid(2)] });
    expect(books([job(2, 10000, later), credit]).entries[0].owed).toBe(1044000);
  });
  it("leaves out cancelled and replaced ones", () => {
    const [old, now] = [job(1, 100), job(2, 200, { relation: ["04", uuid(1)] })];
    expect(books([now, old]).entries.map((one) => one.state)).toEqual(["on", "replaced"]);
    // A chain of three, newest first.
    expect(books([job(3, 1, { relation: ["04", uuid(2)] }), now, old]).entries.map((one) => one.state)).toEqual(["on", "replaced", "replaced"]);
    const valid = new Map([[uuid(1), { valid: true, cancelled: "" }], [uuid(2), { valid: true, cancelled: "" }]]);
    expect(books([old, now], valid).entries[0]).toMatchObject({ state: "on", notices: [{ id: "replacedValid" }] });
    expect(books([old], new Map([[uuid(1), { valid: false, cancelled: "2026-12-01" }]])).entries[0].state).toBe("cancelled");
    // A payment that was replaced does not pay twice.
    const doc = [{ uuid: uuid(4), number: 1, before: 11600, paid: 5800 }];
    expect(books([job(4, 10000, later), payment({ n: 6, docs: doc }), payment({ n: 7, docs: doc, relation: ["04", uuid(6)] })]).entries[0]).toMatchObject({ paid: 580000, owed: 580000 });
  });
  it("only misses in the SAT's list what the list covers", () => {
    const list = new Map([1, 2].map((n) => [uuid(n), { valid: true, cancelled: "" }]));
    const { entries } = books([job(1, 1), job(2, 1), job(3, 1), job(4, 1, { date: "2026-12-01T00:00:00" }), job(5, 1, { from: SHOP, to: ME })], list);
    expect(entries.map(ids)).toEqual([[], [], ["unknownStatus"], [], []]);
  });
  it("warns about what an accountant would", () => {
    const bought = { from: SHOP, to: ME };
    expect(ids(books([job(1, 5000, { ...bought, form: "01" })]).entries[0])).toEqual(["cash"]);
    expect(ids(books([job(1, 1000, { ...bought, form: "01" })]).entries[0])).toEqual([]);
    expect(ids(books([job(1, 100, { ...bought, use: "S01" })]).entries[0])).toEqual(["noEffect"]);
    expect(ids(books([job(1, 100, { total: 150 })]).entries[0])).toEqual(["sum"]);
    expect(ids(books([job(1, 100, { currency: "USD" })]).entries[0])).toEqual(["rate"]);
    expect(ids(books([job(1, 100, { stamped: false })]).entries[0])).toEqual(["unstamped"]);
    expect(ids(books([job(1, 100, { from: SHOP, to: ANA })]).entries[0])).toEqual(["stranger"]);
    expect(books(Object.values(pile())).entries.flatMap(ids).filter((id) => id === "sum")).toEqual([]);
  });
  it("puts VAT in the month the money moved", () => {
    const files = [job(1, 1000), job(2, 10000, later), payment({ n: 3, docs: [{ uuid: uuid(2), number: 1, before: 11600, paid: 5800 }] }), job(4, 500, { from: SHOP, to: ME }), job(5, 100, { kind: "E", relation: ["01", uuid(1)] })];
    const { months, missed } = flowOf(books(files).entries);
    expect(missed).toBe(0);
    expect(Object.fromEntries(months)).toMatchObject({ "2026-11": { vatIn: 14400, vatOut: 8000 }, "2026-12": { vatIn: 80000, vatOut: 0 } });
  });
  it("works out the VAT of old payments from their invoice", () => {
    const old = payment({ n: 3, old: true, docs: [{ uuid: uuid(2), number: 1, before: 11600, paid: 5800 }] });
    expect(flowOf(books([job(2, 10000, later), old]).entries).months.get("2026-12")!.vatIn).toBe(80000);
    expect(flowOf(books([old]).entries).missed).toBe(1);
  });
  it("turns other currencies into pesos", () => {
    const bill = job(2, 100, { ...later, currency: "USD", rate: 18 });
    // Paid in pesos: one peso is worth 0.05 dollars.
    const paid = payment({ n: 3, docs: [{ uuid: uuid(2), number: 1, before: 116, paid: 116, currency: "USD", equal: 0.05 }] });
    const { entries } = books([bill, paid]);
    expect(entries[0].owed).toBe(0);
    expect(flowOf(entries).months.get("2026-12")!.vatIn).toBe(32000);
  });
});

describe("excel", () => {
  const { entries, repeated } = books(Object.values(pile()));
  const sheets = sheetsOf(entries, { repeated });
  const cell = (name: string, column: string, row = 0) => {
    const found = sheets.find((one) => one.name === name)!;
    return found.rows[row][found.head.indexOf(column)];
  };
  it("has the sheets that have something to say", () => {
    expect(sheets.map((one) => one.name)).toEqual(["Emitidas por mes", "Recibidas por mes", "IVA por mes", "Emitidas", "Recibidas", "Conceptos", "Por cobrar", "Por pagar", "Pagos", "Clientes", "Proveedores", "Nómina", "Nómina por concepto", "Retenciones", "Canceladas y sustituidas", "Avisos", "Cómo se calculó"]);
    expect(sheetsOf(books([job(1, 1)]).entries).map((one) => one.name)).toEqual(["Emitidas por mes", "IVA por mes", "Emitidas", "Conceptos", "Clientes", "Cómo se calculó"]);
  });
  it("takes credit notes away and leaves replaced ones out", () => {
    const issued = sheets.find((one) => one.name === "Emitidas")!;
    const kinds = issued.rows.map((row) => row[issued.head.indexOf("Tipo")]);
    expect(kinds.filter((kind) => kind === "Nota de crédito")).toHaveLength(1);
    expect(issued.rows[kinds.indexOf("Nota de crédito")][issued.head.indexOf("Total")]).toEqual({ money: -179800 });
    expect(issued.rows.some((row) => row.includes(uuid(10)))).toBe(false);
    expect(cell("Canceladas y sustituidas", "Estado")).toBe("Sustituida");
  });
  it("adds the same by month, by client and by invoice", () => {
    const add = (name: string, column: string) => {
      const found = sheets.find((one) => one.name === name)!;
      return found.rows.reduce((all, row) => all + ((row[found.head.indexOf(column)] as { money: number } | null)?.money ?? 0), 0);
    };
    for (const [month, person, list] of [["Emitidas por mes", "Clientes", "Emitidas"], ["Recibidas por mes", "Proveedores", "Recibidas"]]) {
      expect(add(month, "Total")).toBe(add(person, "Total"));
      expect(add(month, "Total")).toBe(add(list, "Total"));
      expect(add(month, "IVA")).toBe(add(list, "IVA total"));
    }
  });
  it("writes sums that follow the filters", () => {
    const files = unzipSync(excelOf(entries, { repeated }));
    const issued = strFromU8(files["xl/worksheets/sheet4.xml"]);
    expect(issued).toMatch(/<row r="1"><c r="[A-Z]+1" s="5"><f>SUBTOTAL\(109,([A-Z]+)3:\1\d+\)<\/f><v>[\d.-]+<\/v>/);
    expect(issued).toContain('<autoFilter ref="A2:');
    for (const [name, data] of Object.entries(files)) if (/\.(xml|rels)$/.test(name)) expect(() => parseXml(strFromU8(data)), name).not.toThrow();
  });
  it("writes only the ones asked for, and still knows what they pay", () => {
    const paying = entries.find((one) => one.invoice.kind === "P")!;
    expect(sheetsOf(entries, { only: new Set([paying.id]) }).map((one) => one.name)).toEqual(["IVA por mes", "Pagos", "Cómo se calculó"]);
  });
});

describe("pages", () => {
  const face = (weight: number) => readFace(new Uint8Array(readFileSync(new URL(`../../../public/fonts/onest-${weight}.ttf`, import.meta.url))));
  const faces = [face(400), face(700)] as const;
  const codes: string[] = [];
  const tools = { type: new Typesetter([...faces], (text) => text.length * 0.5), code: (text: string) => (codes.push(text), { size: 57, runs: [[0, 0, 7] as [number, number, number]] }), units: { H87: "Pieza" } };
  /** Everything written on each page, with its place. */
  const print = (xml: string, paper: "letter" | "a4" = "letter") => {
    const root = parseXml(xml);
    const made = draw(root, readInvoice(root)!, { color: "#0f5c4a", logo: null, paper }, tools);
    const pages = made.pages.map((ops) => {
      const words: { x: number; y: number; text: string; end: number }[] = [];
      const pen = { box: () => {}, shape: () => {}, drawn: () => {}, emoji: () => {}, link: () => {}, picture: () => true, text: (x: number, y: number, text: string, size: number, style: number) => void words.push({ x, y, text, end: x + tools.type.width(text, style) * size }) };
      ops.forEach((op) => op(pen));
      return words;
    });
    return { made, pages, text: pages.flat().map((one) => one.text).join(" ") };
  };
  it("prints what the rules ask for", () => {
    const { text } = print(job(1, 1234.5));
    for (const words of [ME.rfc, SHOP.rfc, uuid(1), "PUE Pago en una sola exhibición", "03 Transferencia electrónica de fondos", "G03 Gastos en general", "601 General de Ley Personas Morales", "MIL CUATROCIENTOS TREINTA Y DOS PESOS 02/100 M.N.", "Este documento es una representación impresa de un CFDI 4.0", "00001000000500000001", "Página 1 de 1"]) expect(text).toContain(words);
  });
  it("keeps every page inside its margins", () => {
    for (const [name, xml] of Object.entries(pile())) {
      for (const paper of ["letter", "a4"] as const) {
        const { made, pages } = print(xml, paper);
        for (const page of pages) for (const one of page) {
          expect(one.x, `${name}: ${one.text}`).toBeGreaterThanOrEqual(35);
          expect(one.end, `${name}: ${one.text}`).toBeLessThanOrEqual(made.width - 34);
          expect(one.y, `${name}: ${one.text}`).toBeLessThanOrEqual(made.height - 20);
        }
      }
    }
  });
  it("prints every line of a long invoice", () => {
    const { pages, text } = print(pile()["larga-16.xml"]);
    expect(pages.length).toBeGreaterThan(2);
    for (let n = 1; n <= 90; n++) expect(text).toContain(`Producto de prueba número ${n}`);
    expect(pages.every((page) => page.some((one) => one.text === "Descripción") || page === pages.at(-1))).toBe(true);
  });
  it("prints a description longer than a page", () => {
    const { pages, text } = print(invoice({ n: 1, items: [{ text: Array.from({ length: 2500 }, (_, at) => `p${at}`).join(" "), price: 1 }] }));
    expect(pages.length).toBeGreaterThan(1);
    expect(text).toContain("p2499");
  });
  it("puts a second code on waybills and prints the whole complement", () => {
    codes.length = 0;
    const { text } = print(job(1, 100, { extra: waybill }));
    expect(codes[1]).toBe("https://verificacfdi.facturaelectronica.sat.gob.mx/verificaccp/default.aspx?IdCCP=CCC0A1B2-1111-4222-8333-ABCDEF012345&FechaOrig=2026-11-20T06:00:00&FechaTimb=2026-11-10T10:20:30");
    for (const words of ["ABC1234", "Café en grano", "Avenida Ficticia", "LIC000001"]) expect(text).toContain(words);
  });
  it("trims the font without losing a letter", () => {
    const [regular] = faces;
    const used = [..."Página ñ 1,234"].map((letter) => regular.glyphs.get(letter.codePointAt(0)!)!);
    const bytes = trimFace(regular, used);
    expect(bytes.length).toBeLessThan(regular.bytes.length / 3);
    const view = new DataView(bytes.buffer);
    let sum = 0;
    for (let n = 0; n < view.getUint16(4); n++) sum += view.getUint32(12 + n * 16 + 12);
    expect(sum).toBeLessThanOrEqual(bytes.length);
  });
});

describe("words and names", () => {
  it.each([
    [0, "MXN", "CERO PESOS 00/100 M.N."],
    [100, "MXN", "UN PESO 00/100 M.N."],
    [2116_50, "MXN", "DOS MIL CIENTO DIECISÉIS PESOS 50/100 M.N."],
    [100_000_00, "MXN", "CIEN MIL PESOS 00/100 M.N."],
    [1_000_000_00, "USD", "UN MILLÓN DE DÓLARES 00/100 USD"],
    [21_031_001_99, "MXN", "VEINTIÚN MILLONES TREINTA Y UN MIL UN PESOS 99/100 M.N."],
    [555_00, "JPY", "QUINIENTOS CINCUENTA Y CINCO 00/100 JPY"],
  ])("writes %i %s", (amount, currency, words) => expect(inWords(amount, currency)).toBe(words));
  it("never repeats a file name", () => {
    const { entries } = books([job(1, 1, { folio: "1/2" }), job(2, 1, { folio: "1:2" })]);
    expect(nameFiles(entries, { name: "full", folders: "month" })).toEqual(["2026-11/2026-11-10 PAPELES INVENTADOS & HIJOS A 1 2", "2026-11/2026-11-10 PAPELES INVENTADOS & HIJOS A 1 2 (2)"]);
  });
  it("finds the complement by its path", () => expect(kid(parseXml(job(1, 1)), "Complemento", "TimbreFiscalDigital")).toBeDefined());
});
