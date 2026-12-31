import { describe, expect, it } from "vitest";
import { cook, datesOf, groupsOf, isBlank, linesOf, newEntry, newResume, readResume, review, strangeLetters, webOf } from "./resume";
import { sample } from "./sample";
import { cents, cookSale, following, inWords, newItem, newSale, nextFolio, numberOf, readSale, sampleSale, sumsOf, turnInto } from "./sale";
import { pack, shaped, unpack } from "./store";

describe("résumé", () => {
  it("reads dates the way people leave them", () => {
    expect(datesOf(newEntry({ fromMonth: 3, fromYear: "2023", now: true }), "es")).toBe("mar 2023 – actual");
    expect(datesOf(newEntry({ fromYear: "2013", toYear: "2017" }), "en")).toBe("2013 – 2017");
    expect(datesOf(newEntry({ toYear: "2017" }), "es")).toBe("2017");
    expect(datesOf(newEntry({ fromYear: "2017", toYear: "2017" }), "es")).toBe("2017");
    expect(datesOf(newEntry({ fromMonth: 3 }), "es")).toBe("");
  });
  it("cleans pasted lists and splits skills", () => {
    expect(linesOf("• Uno\n  - Dos  dos\n\n* 5 % más")).toEqual(["Uno", "Dos dos", "5\u00a0% más"]);
    expect(groupsOf("Ventas: CRM, trato; cierre.\nExcel, Word\nInglés")).toEqual([{ name: "Ventas", items: ["CRM", "trato", "cierre"] }, { name: "", items: ["Excel", "Word", "Inglés"] }]);
  });
  it("only links to web addresses", () => {
    expect(webOf("linkedin.com/in/ana")).toBe("https://linkedin.com/in/ana");
    expect(webOf("javascript:alert(1)")).toBe("");
    expect(webOf("mi portafolio")).toBe("");
  });
  it("leaves out what is empty and says what is missing", () => {
    const resume = newResume("es", "us-letter");
    expect(isBlank(resume)).toBe(true);
    expect(cook(resume, true).sections).toEqual([]);
    Object.assign(resume, sample("es"));
    expect(isBlank(resume)).toBe(false);
    expect(review(resume, 1)).toEqual([]);
    resume.person.email = "ana@";
    resume.person.name = "李娜 🙂";
    expect(review(resume, 3).map((one) => one.hint)).toEqual(["email-bad", "long", "letters"]);
    expect(strangeLetters(cook(resume, true))).toEqual(["李", "娜", "🙂"]);
  });
});

describe("sales", () => {
  it("reads numbers as people type them", () => {
    expect(["1,250.50", "$1 250", "1250,5", ".5", "1,250,000"].map(numberOf)).toEqual([1250.5, 1250, 1250.5, 0.5, 1250000]);
    expect(["", "12x", "1.2.3", "-5"].map(numberOf)).toEqual([null, null, null, null]);
    expect(cents("1.005")).toBe(101);
  });
  it("adds up to the cent, with tax added or included", () => {
    const sale = newSale("quote", "es", "2026-12-31", { items: [newItem({ amount: "3", price: "33.33" }), newItem({ amount: "1.5", price: "10" })], discount: "10", tax: "add" });
    const add = sumsOf(sale);
    expect(add).toMatchObject({ gross: 11499, discount: 1150, net: 10349, tax: 1656, total: 12005 });
    const included = sumsOf({ ...sale, tax: "in" });
    expect(included).toMatchObject({ total: 10349, net: 8922, tax: 1427 });
    expect(sumsOf({ ...sale, tax: "none" }).total).toBe(10349);
  });
  it("writes amounts in words", () => {
    const es = (total: number) => inWords(total * 100, "MXN", "es");
    expect(es(1)).toBe("Un peso 00/100 M.N.");
    expect(es(21)).toBe("Veintiún pesos 00/100 M.N.");
    expect(es(100)).toBe("Cien pesos 00/100 M.N.");
    expect(es(1531)).toBe("Mil quinientos treinta y un pesos 00/100 M.N.");
    expect(es(21000)).toBe("Veintiún mil pesos 00/100 M.N.");
    expect(es(101101)).toBe("Ciento un mil ciento un pesos 00/100 M.N.");
    expect(es(1000000)).toBe("Un millón de pesos 00/100 M.N.");
    expect(es(2000516)).toBe("Dos millones quinientos dieciséis pesos 00/100 M.N.");
    expect(inWords(3657480, "MXN", "es")).toBe("Treinta y seis mil quinientos setenta y cuatro pesos 80/100 M.N.");
    expect(inWords(123450, "USD", "en")).toBe("One thousand two hundred thirty-four dollars 50/100 USD");
  });
  it("counts folios", () => {
    expect(["1", "A-009", "2026-99", "COT", "F12-B"].map(nextFolio)).toEqual(["2", "A-010", "2026-100", "COT", "F13-B"]);
  });
  it("carries the business over, not the customer", () => {
    const first = newSale("quote", "es", "2026-12-31", sampleSale("quote", "es", "2026-12-31"));
    const next = following("quote", first, "es", "2027-01-02");
    expect(next.from).toEqual(first.from);
    expect(next.to.name).toBe("");
    expect(next.folio).toBe("0043");
    const receipt = turnInto("receipt", first, "1", "2027-01-02");
    expect(receipt.paid).toBe("36,574.80");
    expect(cookSale(receipt, false).total).toBe("$36,574.80");
  });
});

describe("backup", () => {
  it("comes back whole, with its picture", async () => {
    const resume = Object.assign(newResume("es", "a4"), sample("es"), { photo: { picture: new Blob(["hola"], { type: "image/jpeg" }), x: 0.5, y: 0.4, zoom: 2 } });
    const back = unpack(await (await pack("resumes", [resume])).text())!;
    const read = readResume(back.items[0], shaped)!;
    expect(await read.photo!.picture.text()).toBe("hola");
    expect(cook(read, false)).toEqual({ ...cook(resume, false), sections: cook(resume, false).sections.map((one, at) => ({ ...one, at: `s-${read.sections[at].id}`, entries: one.entries.map((entry, n) => ({ ...entry, at: `e-${read.sections[at].entries.filter((e) => e.title)[n].id}` })) })) });
  });
  it("survives a damaged file", () => {
    expect(unpack("{}")).toBeNull();
    expect(unpack("no")).toBeNull();
    const read = readResume({ person: { name: 5 }, sections: [{ key: "work", entries: [null, { title: "x", fromMonth: 40 }] }, { key: "toString" }, null], look: { color: "red", size: 900 } }, shaped)!;
    expect(read.person.name).toBe("");
    expect(read.look).toMatchObject({ color: "#4b3fd0", size: 13 });
    expect(read.sections[0].entries[1]).toMatchObject({ title: "x", fromMonth: 0 });
    expect(() => cook(read, true)).not.toThrow();
    expect(readSale({ kind: "quote", items: "x", currency: "BTC" }, shaped)).toMatchObject({ currency: "MXN" });
    expect(readSale({ kind: "bill" }, shaped)).toBeNull();
  });
});
