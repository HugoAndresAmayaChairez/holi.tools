import { describe, expect, it } from "vitest";
import { find, garbled, KINDS, kindsOf, lettersIn, LOOSE, looksScanned, looseOf, sense, wanted, type Piece } from "./text";
import { NUMBERS, numberLine, plainLetters, WATER_START, waterLines } from "./ink";
import { coverLines, pairOn, perCover, plainText, sheetsOf } from "./pack";
import { bodySize, layPage, type PageParts } from "./word";

const size = { width: 600, height: 800 };
const measure = (text: string) => text.length * 0.5;
const piece = (text: string, x: number, y: number, more: Partial<Piece> = {}): Piece => ({ text, x, y, dx: 1, dy: 0, width: text.length * 5, size: 10, font: "f", family: "sans-serif", last: true, ...more });
const page = (...pieces: Piece[]) => ({ size, pieces });

describe("looking for what to cover", () => {
  it("ignores accents, capitals and how the spaces fall", () => {
    const words = page(piece("Ana PÉREZ  López", 50, 100));
    expect(find(words, wanted("perez lopez")!, measure)).toHaveLength(1);
    expect(find(words, wanted("lópez")!, measure)[0][0].x).toBeLessThan((50 + 11 * 5 - 5) / 600);
    expect(wanted("  ")).toBeNull();
  });
  it("goes on in the next line and finds numbers written with spaces", () => {
    expect(find(page(piece("vive Ana", 50, 100), piece("Pérez aquí", 50, 114)), wanted("ana perez")!, measure)[0]).toHaveLength(2);
    expect(find(page(piece("CLABE 012 180 01234567890 1", 50, 100)), wanted("012180012345678901")!, measure)).toHaveLength(1);
  });
  it.each([
    ["mail", "escribe a ana.lopez@ejemplo.com.mx hoy", "fecha 12@ hoy"],
    ["phone", "tel. (55) 1234-5678", "folio 12345"],
    ["id", "CURP PELJ850101HDFRPN09", "ABC-123"],
    ["account", "cuenta 0123 4567 8901 2345", "año 2026"],
  ] as const)("knows a %s", (kind, yes, no) => {
    expect(find(page(piece(yes, 50, 100)), KINDS[kind], measure)).toHaveLength(1);
    expect(find(page(piece(no, 50, 100)), KINDS[kind], measure)).toHaveLength(0);
  });
  it.each([
    ["pt", "phone", "ligue (11) 91234-5678", "pedido 12345"],
    ["pt", "id", "CPF 123.456.789-09", "valor 1.234,56"],
    ["pt", "id", "CNPJ 12.345.678/0001-95", "lei 13.709/2018"],
    ["fr", "phone", "tél. 06 12 34 56 78", "le 12 34"],
    ["fr", "id", "n° 2 85 05 78 006 084 36", "article 2 85"],
    ["fr", "account", "FR76 3000 6000 0112 3456 7890 189", "en 2026 pour cette fois seulement"],
    ["de", "phone", "Tel. 030 1234567", "PLZ 10115"],
    ["de", "id", "Steuer-ID 12 345 678 901", "Seite 12 345"],
    ["de", "account", "DE89 3704 0044 0532 0130 00", "am 12 Mai 2026 hier dort"],
    ["it", "phone", "cell. 333 123 4567", "n. 333"],
    ["it", "id", "CF RSSMRA85T10A562S", "ROSSI MARIO"],
  ] as const)("in %s knows a %s", (lang, kind, yes, no) => {
    expect(find(page(piece(yes, 50, 100)), kindsOf(lang)[kind], measure)).toHaveLength(1);
    expect(find(page(piece(no, 50, 100)), kindsOf(lang)[kind], measure)).toHaveLength(0);
  });
  it("covers the letters where they really are, not where another font would put them", () => {
    const one = piece("ii WW", 50, 100, { width: 30 });
    const letters = [["i", 50, 2], ["i", 52, 2], ["W", 60, 10], ["W", 70, 10]].map(([text, x, width]) => ({ text: String(text), x: Number(x), y: 100, width: Number(width) }));
    const [[box]] = find({ ...page(one), letters }, wanted("ww")!, measure);
    expect([box.x * 600, (box.x + box.width) * 600]).toEqual([expect.closeTo(58.5), expect.closeTo(81.5)]);
    // Letters from somewhere else on the page do not count, and a drawing that says another thing is not trusted.
    expect(lettersIn(one, [...letters, { text: "x", x: 50, y: 200, width: 5 }])).not.toBeNull();
    expect(lettersIn(one, letters.slice(1))).toBeNull();
  });
  it("covers whole words in a scan", () => {
    const [[box]] = find(page(piece("Quintanar, ", 50, 100, { width: 60, whole: { top: 91, bottom: 103 } })), wanted("intan")!, measure);
    expect([box.x * 600, box.width * 600, box.y * 800, box.height * 800]).toEqual([50, 60, 91, 12].map((side) => expect.closeTo(side)));
  });
  it.each([
    ["mail", ["marisol(@ejemplo.com", "marisol Gejemplo.com", "marisol(eejemplo.com", "marisol@ejemplo.com", "marisol @ ejemplo.com.mx", "marisolQejemplo.org"], ["www.ejemplo.com", "el año. Con ella"]],
    ["phone", ["55 l234 5678", "(55) 1234-5678"], ["los siglos oscuros", "folio 12345"]],
    ["id", ["ROQM850101MDFBNROS9", "ROQMS850101AB3", "R0QM85O1O1AB3"], ["obligaciones", "ABC-123"]],
    ["account", ["O12180001234567897", "4152 3l33 1234 5674"], ["solo los siglos", "año 2026"]],
  ] as const)("knows a %s even when a scan is misread", (kind, yes, no) => {
    for (const text of yes) expect(find(page(piece(text, 50, 100)), LOOSE[kind], measure), text).toHaveLength(1);
    for (const text of no) expect(find(page(piece(text, 50, 100)), LOOSE[kind], measure), text).toHaveLength(0);
  });
  it.each([
    ["pt", "id", "CPF l23.4S6.789-O9", "valor 1.234,56"],
    ["pt", "phone", "ligue (1l) 9l234-5678", "pedido 12345"],
    ["pt", "mail", "ana Gexemplo.com.br", "o ano. Com ela"],
    ["fr", "id", "2 8S 05 78 006 084 36", "article 2 85"],
    ["fr", "phone", "O6 12 34 S6 78", "les gosses"],
    ["fr", "account", "FR76 3000 6000 0112 3456 7890 189", "les bois"],
    ["de", "id", "Steuer-ID 12 34S 678 9O1", "Seite 12 345"],
    ["de", "phone", "Tel. 030 l234567", "PLZ 10115"],
    ["it", "id", "CF RSSMRA8ST10A562S", "ROSSI MARIO"],
    ["it", "phone", "cell. 333 l23 4567", "n. 333"],
  ] as const)("in %s knows a misread %s", (lang, kind, yes, no) => {
    expect(find(page(piece(yes, 50, 100)), looseOf(lang)[kind], measure)).toHaveLength(1);
    expect(find(page(piece(no, 50, 100)), looseOf(lang)[kind], measure)).toHaveLength(0);
  });
  it("tells pages that must be read as a picture", () => {
    expect(looksScanned(page(piece("1", 0, 0)))).toBe(true);
    const text = page(piece("Un párrafo normal con sus palabras", 0, 0));
    expect(looksScanned(text)).toBe(false);
    const odd = page(piece("\u0002\u0003\u0004\u0005\u0006\u0007".repeat(6), 0, 0));
    expect([garbled(text), garbled(odd), looksScanned(odd)]).toEqual([false, true, true]);
  });
});

describe("a page on its side", () => {
  it("has little sense", () => {
    expect(sense("El presente contrato se celebra entre Juan y la empresa, por 1,500.00")).toBeGreaterThan(0.6);
    expect(sense("XxX CNO 7) EDOPDO - IVE o == EIECcHE D > : o colo =")).toBeLessThan(0.45);
    expect(sense("")).toBe(0);
  });
});

describe("what is written on the pages", () => {
  it("numbers from the page and with the number asked for", () => {
    const say = (now: number, last: number) => `Página ${now} de ${last}`;
    expect(numberLine({ ...NUMBERS, from: 2 }, 0, 5, size, 0, say)).toBeNull();
    expect(numberLine({ ...NUMBERS, from: 2, form: "page" }, 1, 5, size, 0, say)!.text).toBe("Página 1 de 4");
    expect(numberLine({ ...NUMBERS, first: 10, form: "of", corner: "tr" }, 4, 5, size, 0, say)).toMatchObject({ text: "14 / 14", anchor: 1 });
  });
  it("fits the watermark inside the page", () => {
    const [one] = waterLines({ ...WATER_START, text: "COPIA" }, size, 0, measure);
    expect(one.width).toBeLessThan(Math.hypot(600, 800));
    expect(waterLines({ ...WATER_START, text: "COPIA", lay: "tile" }, size, 0, measure).length).toBeGreaterThan(5);
    expect(waterLines(WATER_START, size, 0, measure)).toEqual([]);
    expect([plainLetters("Señor €"), plainLetters("日本")]).toEqual([true, false]);
  });
});

describe("papers for an application", () => {
  const files = ["a", "b", "pdf", "c"].map((id) => ({ id, turn: 0 }));
  const ids = (pair: boolean) => sheetsOf({ files, pair }, (id) => id !== "pdf").map((sheet) => sheet.map(({ id }) => id).join("+"));
  it("puts two photos on a sheet only when asked, and never with a PDF", () => {
    expect(ids(false)).toEqual(["a", "b", "pdf", "c"]);
    expect(ids(true)).toEqual(["a+b", "pdf", "c"]);
  });
  it("keeps both photos inside the sheet, one under the other", () => {
    const [one, two] = pairOn(size, [{ width: 4000, height: 3000 }, { width: 300, height: 900 }]);
    expect(one.width / one.height).toBeCloseTo(4 / 3);
    expect(one.y + one.height).toBeLessThan(two.y);
    expect(two.y + two.height).toBeLessThan(800);
  });
  it("lists what is inside, with long names cut to fit", () => {
    const lines = coverLines("Beca 🎓 2027", [{ name: "Acta", page: 2 }, { name: "x".repeat(300), page: 14 }], 20, size, measure);
    expect(lines[0].text).toBe("Beca 2027");
    expect(lines.map(({ text }) => text)).toEqual(expect.arrayContaining(["21.", "Acta", "2", "22.", "14"]));
    expect(lines[5].text.endsWith("…")).toBe(true);
    expect(perCover(size)).toBeGreaterThan(15);
    expect(plainText("  a\u200b  b ")).toBe("a b");
  });
});

describe("from a page to Word", () => {
  const parts = (pieces: Piece[], more: Partial<PageParts> = {}): PageParts => ({ size, pieces, faces: new Map([["b", { name: "X-Bold", bold: true, italic: false }]]), pictures: [], rules: [], ...more });
  const long = "palabras que llenan todo el renglón de lado a lado de la hoja";
  it("joins the lines of a paragraph and knows a title", () => {
    const one = parts([piece("Contrato", 260, 80, { size: 20, width: 80, font: "b" }), ...[120, 132, 144].map((y) => piece(long, 60, y, { width: 480 })), piece("fin.", 60, 156)]);
    const { blocks } = layPage(one, bodySize([one]));
    expect(blocks.map(({ kind }) => kind)).toEqual(["para", "para"]);
    expect(blocks[0]).toMatchObject({ heading: 1, align: "center", runs: [{ bold: true }] });
    expect(blocks[1].kind === "para" && blocks[1].runs[0].text.endsWith("hoja fin.")).toBe(true);
  });
  it("makes a table from cells in a row", () => {
    const rows = ["Uno", "Dos", "Tres"].flatMap((name, at) => [piece(name, 60, 100 + at * 20, { last: false }), piece(`${at}00.00`, 400, 100 + at * 20)]);
    const [table] = layPage(parts(rows), 10).blocks;
    expect(table.kind === "table" && table.rows.map((row) => row.cells.length)).toEqual([2, 2, 2]);
  });
  it("never asks for more room than the page has", () => {
    const { blocks, margin } = layPage(parts([piece("arriba", 60, 40), piece("abajo", 60, 790)]), 10);
    const used = blocks.reduce((sum, block) => sum + block.before + (block.kind === "para" ? block.pitch : 0), margin[0] + margin[2]);
    expect(used).toBeLessThanOrEqual(800);
  });
});
