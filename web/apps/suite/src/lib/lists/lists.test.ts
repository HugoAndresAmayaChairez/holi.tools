import { describe, expect, it } from "vitest";
import { show, type Cell } from "./cell";
import { goodCurp, mend, mendEmail, nameCase, readPhone, toDate, writePhone, type Fixes } from "./fix";
import { kindOf, toNumber, usesComma } from "./kind";
import { alike, FRESH, nameWords, run, type Recipe, type Source } from "./plan";
import { findHeader, openTable, readCsv, readSheets, readTables } from "./read";
import { pageOf, writeCards, writeCsv, writeXlsx } from "./write";

const words = { column: "Columna", origin: "Archivo" };
const sources = (...lists: Cell[][][]): Source[] => lists.map((rows, id) => ({ id, file: `lista${id + 1}.csv`, sheet: "", rows }));
const recipe = (change: Partial<Recipe> & { headers?: number[] } = {}, amount = 1): Recipe => ({ ...FRESH, sources: Array.from({ length: amount }, (_, id) => ({ id, header: change.headers?.[id] ?? 0 })), ...change });
const shown = ({ rows }: { rows: { cells: Cell[] }[] }) => rows.map(({ cells }) => cells.map(show));

describe("reading", () => {
  it("finds the mark, the quotes and the line breaks of a CSV", () => {
    expect(readCsv('a;b\r\n"x;1";"di ""hola""\nya"\r\n;2\r\n')).toEqual([["a", "b"], ["x;1", 'di "hola"\nya'], [null, "2"]]);
    expect(readCsv("sep=|\na|b\n1|2")).toEqual([["a", "b"], ["1", "2"]]);
    expect(readCsv("a\tb\n=\"0012\"\t3,5")).toEqual([["a", "b"], ["0012", "3,5"]]);
    expect(readCsv("solo\nuno")).toEqual([["solo"], ["uno"]]);
    expect(readCsv('a,b\n"sin cerrar')).toEqual([["a", "b"], ["sin cerrar"]]);
  });
  it("reads a CSV that Excel saved in Windows-1252", () => {
    const bytes = Uint8Array.from("Nombre,Año\nPeña,1", (letter) => letter.charCodeAt(0));
    expect(readSheets(bytes)[0].rows).toEqual([["Nombre", "Año"], ["Peña", "1"]]);
  });
  it("reads web pages that call themselves .xls", () => {
    const page = "<html><table><tr><th>Nombre</th><th colspan=2>Tel</th></tr><tr><td>Jos&eacute;</td><td>1</td><td>2</td></tr></table></html>";
    expect(readSheets(new TextEncoder().encode(page))[0].rows).toEqual([["Nombre", "Tel"], ["José", "1", "2"]]);
  });
  it("reads the XML that Excel 2003 wrote", () => {
    const page = '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns:ss="x"><Worksheet ss:Name="Uno"><Table><Row><Cell><Data ss:Type="String">Alta</Data></Cell><Cell ss:Index="3"><Data ss:Type="String">Total</Data></Cell></Row><Row ss:Index="3"><Cell><Data ss:Type="DateTime">2024-03-05T00:00:00.000</Data></Cell><Cell ss:Index="3"><Data ss:Type="Number">12.5</Data></Cell></Row></Table></Worksheet></Workbook>';
    expect(readSheets(new TextEncoder().encode(page))).toEqual([{ name: "Uno", rows: [["Alta", null, "Total"], [], [{ n: 45356, f: "dd/mm/yyyy" }, null, 12.5]] }]);
  });
  it("finds the titles under a heading, and knows when there are none", () => {
    expect(findHeader([["Reporte 2026"], [], ["Nombre", "Teléfono"], ["Ana", "3312345678"], ["Luis", "3312345679"]])).toBe(2);
    expect(findHeader([["Ana Ruiz", "3312345678"], ["Luis Paz", "3312345679"]])).toBe(-1);
  });
  it("writes a workbook that it can read back the same", async () => {
    const row: Cell[] = ["José & <hijos>", 12.5, { n: 1234, f: "00000" }, { n: 45356, f: "dd/mm/yyyy" }, { n: 1234.5, f: "$#,##0.00" }, true, null, "0012"];
    const columns = Array.from({ length: 30 }, (_, at) => ({ name: `c${at}` }));
    const wide = [...row, ...Array.from({ length: 22 }, () => "z")];
    const file = new Blob([writeXlsx([pageOf("Lista", columns, [wide]), pageOf("Repetidos", columns, [wide])]) as BlobPart]);
    const sheets = await readTables(file);
    expect(sheets.map(({ name }) => name)).toEqual(["Lista", "Repetidos"]);
    expect(sheets[0].rows[1]).toEqual(wide);
    expect((await openTable(file)).sheets[0].rows[1].slice(0, 6)).toEqual(["José & <hijos>", "12.5", "01234", "05/03/2024", "$1,234.50", "VERDADERO"]);
  });
});

describe("kinds", () => {
  it("are told by the title and by what is inside", () => {
    expect(kindOf("Tel.", ["33 1234 5678", 3312345678])).toBe("phone");
    expect(kindOf("Dato", ["ana@a.com", "luis@b.mx"])).toBe("email");
    expect(kindOf("Folio", [100234, 100235])).toBe("text");
    expect(kindOf("Total", ["$1,200.00", "300"])).toBe("number");
    expect(kindOf("Alta", ["03/04/2024", "2024-05-06"])).toBe("date");
    expect(kindOf("CURP", ["GOMC900512HJCMRR05", "x"])).toBe("code");
    expect(kindOf("Clabe", ["012345678901234567"])).toBe("text");
    expect(kindOf("Código", ["0012", "0013"])).toBe("text");
  });
  it("read amounts with either mark", () => {
    expect(toNumber("1,234.50")).toBe(1234.5);
    expect(toNumber("(500)")).toBe(-500);
    expect(toNumber("12.5%")).toEqual({ n: 0.125, f: "0.00%" });
    expect(toNumber("1.234,50", true)).toBe(1234.5);
    expect(usesComma(["1.234,50", "20,10"])).toBe(true);
    expect(usesComma(["1,234", "2,500.10"])).toBe(false);
    expect(toNumber("12 bis")).toBeNull();
  });
});

describe("fixes", () => {
  it.each([
    ["JUAN PÉREZ DE LA CRUZ", "Juan Pérez de la Cruz"],
    ["maría josé o'connor", "María José O'Connor"],
    ["Ana McDonald lópez", "Ana McDonald López"],
    ["ABARROTES LUPITA SA DE CV", "Abarrotes Lupita SA de CV"],
    ["JOSÉ ÁNGEL", "José Ángel"],
  ])("writes %s as %s", (from, to) => expect(nameCase(from)).toBe(to));
  it.each([
    ["3312345678", "33 1234 5678"],
    ["(33) 1234-5678", "33 1234 5678"],
    ["044 33 1234 5678", "33 1234 5678"],
    ["+52 1 312 123 4567", "312 123 4567"],
    ["01 800 123 4567", "800 123 4567"],
    ["5215512345678", "55 1234 5678"],
    ["33 1234 5678 ext. 12", "33 1234 5678 ext. 12"],
    ["+1 (415) 555-0100", "+14155550100"],
  ])("writes the phone %s as %s", (from, to) => expect(writePhone(readPhone(from, "MX")!, "MX", "spaced")).toBe(to));
  it("does not make up phones", () => {
    for (const text of ["12345678", "331234567", "0000000000", "33123456789"]) expect(readPhone(text, "MX"), text).toBeNull();
  });
  it.each([
    [" Ana@Gmial.com ", "ana@gmail.com"],
    ["luis@hotmail.con", "luis@hotmail.com"],
    ["luis@hotmail.es", "luis@hotmail.es"],
    ["eva@yahoo.com.mx", "eva@yahoo.com.mx"],
    ["Eva <eva@empresa.mx>", "eva@empresa.mx"],
    ["eva@gmail,com", "eva@gmail.com"],
    ["eva@empresa.co", "eva@empresa.co"],
  ])("mends %s", (from, to) => expect(mendEmail(from)).toBe(to));
  it("reads dates people write, and refuses the impossible", () => {
    expect(show(toDate("3/4/24", true))).toBe("03/04/2024");
    expect(show(toDate("3/4/24", false))).toBe("04/03/2024");
    expect(show(toDate("5 de marzo de 2024", true))).toBe("05/03/2024");
    expect(show(toDate("12-ene-85", true))).toBe("12/01/1985");
    expect(show(toDate("2024-02-29 3:05 pm", true))).toBe("29/02/2024 15:05");
    expect(toDate("31/02/2024", true)).toBeNull();
    expect(toDate("29/02/2023", true)).toBeNull();
  });
  it("mends broken letters and leaves good ones", () => {
    expect(mend("JosÃ© PeÃ±a")).toBe("José Peña");
    expect(mend("Año São Ângela")).toBe("Año São Ângela");
  });
  it("checks the last digit of a CURP", () => {
    // The example people use to explain how a CURP is made.
    expect(goodCurp("HEGG560427MVZRRL04")).toBe(true);
    expect(goodCurp("HEGG560427MVZRRL05")).toBe(false);
  });
});

describe("putting lists together", () => {
  const a: Cell[][] = [["Nombre", "Teléfono", "Correo"], ["ANA RUIZ", "3312345678", "ana@a.com"], ["Luis Paz", null, "luis@a.com"]];
  const b: Cell[][] = [["Tel.", "E-mail", "Cliente", "Ciudad"], ["33 1234 5678", null, "Ana Ruiz", "Tequila"], ["3399999999", "eva@a.com", "Eva Sol", "Tala"]];
  it("matches titles that mean the same", () => {
    const made = run(sources(a, b), recipe({}, 2), words);
    expect(made.columns.map(({ name, kind }) => [name, kind])).toEqual([["Nombre", "name"], ["Teléfono", "phone"], ["Correo", "email"], ["Ciudad", "text"]]);
    expect(shown(made)[2]).toEqual(["Ana Ruiz", "33 1234 5678", "", "Tequila"]);
  });
  it("keeps two phones of one list apart", () => {
    const both: Cell[][] = [["Nombre", "Teléfono", "Celular"], ["Ana", "3312345678", "3300000001"]];
    const one: Cell[][] = [["Nombre", "Tel"], ["Eva", "3300000002"]];
    expect(run(sources(both, one), recipe({}, 2), words).columns.map(({ name }) => name)).toEqual(["Nombre", "Teléfono", "Celular", "Tel"]);
  });
  it("lets a column go out and come back", () => {
    const apart = run(sources(a, b), recipe({ apart: ["1:0"] }, 2), words);
    expect(apart.columns.map(({ name }) => name)).toContain("Tel.");
    const id = apart.columns.find(({ name }) => name === "Tel.")!.id;
    const back = run(sources(a, b), recipe({ apart: ["1:0"], join: { [id]: "telefono" } }, 2), words);
    expect(back.columns).toHaveLength(4);
  });
  it("joins name and surname without losing either", () => {
    const made = run(sources([["Nombre", "Apellido"], ["ana", "ruiz"]]), recipe({ join: { apellido: "nombre" } }), words);
    expect(shown(made)).toEqual([["Ana Ruiz"]]);
  });
  it("finds repeated people and fills their gaps", () => {
    const made = run(sources(a, b), recipe({ dupes: { on: true, by: ["telefono"], keep: "merge", alike: false } }, 2), words);
    expect(made.removed).toBe(1);
    expect(shown(made)[0]).toEqual(["Ana Ruiz", "33 1234 5678", "ana@a.com", "Tequila"]);
    // Two people without a phone are not the same person.
    expect(made.rows).toHaveLength(3);
    expect(made.chances.telefono).toBe(1);
  });
  it("keeps the last one, or everything, when asked", () => {
    const by = ["telefono"];
    expect(shown(run(sources(a, b), recipe({ dupes: { on: true, by, keep: "last", alike: false } }, 2), words))[0][2]).toBe("");
    expect(run(sources(a, b), recipe({ dupes: { on: false, by, keep: "last", alike: false } }, 2), words).rows).toHaveLength(4);
    const spared = run(sources(a, b), recipe({ dupes: { on: true, by, keep: "merge", alike: false }, spared: [2_097_153] }, 2), words);
    expect(spared.removed).toBe(0);
  });
  it("asks about names that look alike instead of deciding", () => {
    const list: Cell[][] = [["Nombre"], ["Juan Pérez"], ["Peres García Juan"], ["Juan López"]];
    const dupes = { on: true, by: [], keep: "merge" as const, alike: true };
    const asked = run(sources(list), recipe({ dupes }), words);
    expect(asked.pairs.map(({ key }) => key)).toEqual(["1-2"]);
    expect(asked.removed).toBe(0);
    expect(run(sources(list), recipe({ dupes, same: ["1-2"] }), words).removed).toBe(1);
    expect(run(sources(list), recipe({ dupes, different: ["1-2"] }), words).pairs).toEqual([]);
  });
  it("matches two lists by a shared column", () => {
    const match = { left: "telefono", right: "tel" };
    const all = run(sources(a, b), recipe({ way: "match", match: { ...match, keep: "all" } }, 2), words);
    expect(all.columns.map(({ name }) => name)).toEqual(["Nombre", "Teléfono", "Correo", "E-mail", "Cliente", "Ciudad"]);
    expect(shown(all).map((row) => row[5])).toEqual(["Tequila", ""]);
    expect(run(sources(a, b), recipe({ way: "match", match: { ...match, keep: "both" } }, 2), words).rows).toHaveLength(1);
    expect(shown(run(sources(a, b), recipe({ way: "match", match: { ...match, keep: "missing" } }, 2), words)).map(([name]) => name)).toEqual(["Luis Paz"]);
  });
  it("marks what it could not fix and accepts what is written by hand", () => {
    const list: Cell[][] = [["Nombre", "Teléfono"], ["Ana", "331234"], ["Eva", "3312345678"], ["Luz", "3312345679"]];
    const made = run(sources(list), recipe(), words);
    expect(made.doubts.get("1|telefono")).toBe("phone");
    const edited = run(sources(list), recipe({ edits: { "1|telefono": "33 0000 1111" } }), words);
    expect(edited.doubts.size).toBe(0);
    expect(edited.tally.phone).toEqual({ fixed: 2, doubt: 0 });
    expect(edited.rows[0].marks[1]).toBe(3);
  });
  it("sorts with the empty ones at the end, and moves columns with their cells", () => {
    const list: Cell[][] = [["Nombre", "Edad"], ["b", 10], [null, 5], ["Á", 9]];
    const made = run(sources(list), recipe({ sort: { by: "nombre", down: true }, order: ["edad", "nombre"] }), words);
    expect(shown(made)).toEqual([["10", "B"], ["9", "Á"], ["5", ""]]);
  });
  it("compares names in any order", () => {
    const same = (a: string, b: string) => alike(nameWords(a), nameWords(b));
    expect(same("Juan Pérez", "PEREZ JUAN CARLOS")).toBe(true);
    expect(same("María de la Luz Ruiz", "Maria Luz Ruis")).toBe(true);
    expect(same("Juan Pérez", "Juana Paredes")).toBe(false);
    expect(same("Juan", "Juan Pérez")).toBe(false);
  });
});

describe("saving", () => {
  const list: Cell[][] = [["Nombre", "Teléfono", "Correo"], ["ana ruiz", "3312345678", "ana@a.com"], ["Sin datos", null, null]];
  const fixes: Fixes = { ...FRESH.fixes, phones: "spaced" };
  it("keeps formulas asleep and phones as they are in a CSV", () => {
    const text = writeCsv([{ name: "a" }, { name: "b" }], [["=1+1", "+52 33 1234 5678"], ["a,b", "-"]]);
    expect(text).toBe("\ufeffa,b\r\n'=1+1,+52 33 1234 5678\r\n\"a,b\",-\r\n");
  });
  it("makes contacts for the phone", () => {
    const { columns, rows } = run(sources(list), recipe({ fixes }), words);
    const { text, people } = writeCards(columns, rows, "MX");
    expect(people).toBe(1);
    expect(text).toContain("FN:Ana Ruiz\r\nTEL;TYPE=CELL:+523312345678\r\nEMAIL;TYPE=INTERNET:ana@a.com");
  });
});
