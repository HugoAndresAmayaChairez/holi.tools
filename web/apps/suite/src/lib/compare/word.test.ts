import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fromText, type Block } from "./blocks";
import { compare } from "./diff";
import { readOdt, readWord, trackedWord } from "./word";

const SPACE = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const run = (text: string, style = "") => `<w:r>${style && `<w:rPr>${style}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (inner: string, props = "") => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${inner}</w:p>`;
const file = (body: string, more: Record<string, string> = {}) =>
  zipSync({ "word/document.xml": strToU8(`<w:document ${SPACE}><w:body>${body}<w:sectPr/></w:body></w:document>`), ...Object.fromEntries(Object.entries(more).map(([path, xml]) => [`word/${path}`, strToU8(xml)])) });
const lines = (blocks: Block[]) => blocks.map(({ label, text }) => (label ? `${label} ${text}` : text));
const flat = (blocks: Block[]) => lines(blocks).join(" ").replace(/\s+/g, " ").trim();

const NUMBERING = `<w:numbering ${SPACE}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1.%2)"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
const item = (text: string, level = 0) => para(run(text), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="5"/></w:numPr>`);

/** A whole paragraph that was inserted: rejecting it removes it, with its number. */
const added = (xml: string) => /<w:rPr><w:ins\b[^>]*\/>/.test(xml) && !/<w:(t|delText)\b/.test(xml.replace(/<w:ins\b[^>]*[^/]>[\s\S]*?<\/w:ins>/g, ""));
/** What Word leaves when someone rejects every change. */
function rejected(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes);
  for (const path of Object.keys(files).filter((one) => one.endsWith(".xml")))
    files[path] = strToU8(strFromU8(files[path]).replace(/<w:p[ >](?:(?!<\/w:p>)[\s\S])*<\/w:p>/g, (one) => (added(one) ? "" : one)).replace(/<w:(ins|del)\b[^>]*\/>/g, "").replace(/<w:ins\b[^>]*>[\s\S]*?<\/w:ins>/g, "").replace(/<\/?w:del\b[^>]*>/g, "").replace(/w:delText/g, "w:t"));
  return zipSync(files);
}

describe("reading Word", () => {
  it("joins runs, reads special letters and skips empty paragraphs", () => {
    const { blocks } = readWord(file(para(run("Renta &amp; dep") + run("ósito &#36;5", "<w:b/>") + "<w:r><w:tab/><w:t>fin</w:t></w:r>") + "<w:p/>" + para("")));
    expect(lines(blocks)).toEqual(["Renta & depósito $5\tfin"]);
  });
  it("writes the numbers that Word puts by itself", () => {
    const { blocks } = readWord(file([item("Objeto"), item("Uno", 1), item("Dos", 1), item("Precio"), item("Tres", 1)].join(""), { "numbering.xml": NUMBERING }));
    expect(blocks.map(({ label }) => label)).toEqual(["1.", "1.a)", "1.b)", "2.", "2.a)"]);
  });
  it("takes tracked changes as accepted, and says so", () => {
    const { blocks, notices } = readWord(file(para(run("Son ") + `<w:del w:id="1"><w:r><w:delText>30</w:delText></w:r></w:del><w:ins w:id="2">${run("45")}</w:ins>` + run(" días"), '<w:rPr><w:ins w:id="3"/></w:rPr>')));
    expect(lines(blocks)).toEqual(["Son 45 días"]);
    expect(notices).toEqual(["tracked"]);
  });
  it("reads a row of a table as a line, and long cells as paragraphs", () => {
    const row = (...cells: string[]) => `<w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join("")}</w:tr>`;
    const { blocks } = readWord(file(`<w:tbl>${row(para(run("Concepto")), para(run("Monto")))}${row(para(run("Uno")) + para(run("Dos")), para(run("Tres")))}</w:tbl>`));
    expect(lines(blocks)).toEqual(["Concepto\tMonto", "Uno", "Dos", "Tres"]);
  });
  it("includes notes, headers and footers, without page numbers", () => {
    const part = (tag: string, text: string) => `<w:${tag} ${SPACE}>${para(run(text))}</w:${tag}>`;
    const { blocks } = readWord(file(para(run("Texto")), { "header1.xml": part("hdr", "Contrato 18"), "header2.xml": part("hdr", "Contrato 18"), "footer1.xml": part("ftr", "Página 1 de 4") }));
    expect(blocks).toEqual([{ label: "", text: "Texto" }, { label: "", text: "Contrato 18", margin: true }]);
  });
});

describe("tracked changes", () => {
  const old = file([item("El arrendador entrega el departamento limpio."), item("La renta será de $9,500 al mes, sin excepción."), item("Queda prohibido fumar dentro del edificio."), para(run("Firman las partes"))].join(""), { "numbering.xml": NUMBERING });
  const now = file([item("El arrendador entrega el departamento limpio y pintado."), item("El inquilino podrá tener una mascota."), para(run("La renta será de ") + run("$10,200", "<w:b/>") + run(" al mes"), '<w:numPr><w:numId w:val="5"/></w:numPr><w:rPr><w:b/></w:rPr>'), para(run("Firman las partes"))].join(""), { "numbering.xml": NUMBERING });
  const both = (first: Uint8Array | string, second: Uint8Array | string) => {
    const [a, b] = [first, second].map((one) => (typeof one === "string" ? { blocks: fromText(one), source: null } : readWord(one)));
    const rows = compare(a.blocks, b.blocks);
    return { a: a.blocks, b: b.blocks, rows, made: trackedWord(a.blocks, b.blocks, rows, b.source) };
  };
  it("accepting gives the new text and rejecting, the old one", () => {
    const { a, b, made } = both(old, now);
    expect(flat(readWord(made).blocks)).toBe(flat(b));
    const text = (blocks: Block[]) => blocks.map((block) => block.text).join(" ").replace(/\s+/g, " ");
    expect(text(readWord(rejected(made)).blocks)).toBe(text(a));
    // The number of what comes back is written by Word, as it was.
    expect(lines(readWord(rejected(made)).blocks)).toEqual(lines(a));
    const xml = strFromU8(unzipSync(made)["word/document.xml"]);
    // What it already had stays: bold and numbers.
    expect(xml).toContain("<w:b/>");
    expect(xml.match(/<w:numPr>/g)).toHaveLength(4);
    expect(xml).toMatch(/<w:ins [^>]*><w:r><w:t xml:space="preserve"> y pintado<\/w:t>/);
  });
  it("brings back a clause that moved with its own number", () => {
    const clauses = ["El inmueble se entrega limpio y pintado.", "Las reparaciones menores corren por cuenta del inquilino.", "Queda prohibido fumar dentro del edificio."];
    const make = (list: string[]) => file(list.map((one) => item(one)).join(""), { "numbering.xml": NUMBERING });
    const { a, made } = both(make(clauses), make([clauses[0], clauses[2], clauses[1]]));
    expect(lines(readWord(rejected(made)).blocks)).toEqual(lines(a));
    const typed = both(file(clauses.map((one, at) => para(run(`${at + 1}. ${one}`))).join("")), make([clauses[0], clauses[2]]));
    expect(strFromU8(unzipSync(typed.made)["word/document.xml"])).toContain("2. Las reparaciones");
  });
  it("works for texts that never were Word files", () => {
    const { a, b, made } = both("1. Uno de los puntos\n2. Pagar $30 cada mes\nAdiós & <gracias>", "1. Uno de los puntos\nAlgo nuevo del todo\n3. Pagar $45 cada mes\nAdiós & <gracias>");
    expect(flat(readWord(made).blocks)).toBe(flat(b));
    expect(flat(readWord(rejected(made)).blocks)).toBe(flat(a));
  });
  it("holds with any mix of paragraphs", () => {
    let seed = 5;
    const next = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    const words = ["renta", "de", "la", "pago", "30", "días", "no", "mensual,", "casa", "firma."];
    const text = () => Array.from({ length: 1 + next(6) }, () => Array.from({ length: 1 + next(9) }, () => words[next(words.length)]).join(" "));
    const make = (list: string[]) => file(list.map((one) => para(one.split(/(?= )/).map((bit) => run(bit)).join(""))).join(""));
    for (let turn = 0; turn < 300; turn++) {
      const first = text();
      const second = next(3) ? first.flatMap((one) => (next(4) ? [one.replace(words[next(words.length)], words[next(words.length)])] : text())) : text();
      const { a, b, made } = both(make(first), second.length ? make(second) : make(["fin"]));
      expect(flat(readWord(made).blocks)).toBe(flat(b));
      expect(flat(readWord(rejected(made)).blocks).replace(/\s/g, "")).toBe(flat(a).replace(/\s/g, ""));
    }
  });
});

describe("LibreOffice", () => {
  it("reads paragraphs, tables and spaces", () => {
    const xml = '<office:text><text:tracked-changes><text:p>no</text:p></text:tracked-changes><text:h>Título</text:h><text:p>Uno<text:s text:c="2"/>dos <text:span>tres</text:span></text:p><text:list><text:list-item><text:p>Punto</text:p></text:list-item></text:list><table:table-row><table:table-cell><text:p>A</text:p></table:table-cell><table:table-cell><text:p>B</text:p></table:table-cell></table:table-row></office:text>';
    const { blocks, notices } = readOdt(zipSync({ "content.xml": strToU8(xml) }));
    expect(lines(blocks)).toEqual(["Título", "Uno  dos tres", "• Punto", "A\tB"]);
    expect(notices).toEqual(["tracked"]);
  });
});
