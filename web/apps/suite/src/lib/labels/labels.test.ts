import { describe, expect, it } from "vitest";
import { bars } from "./barcode";
import { BADGES, fillText, follow, LABELS, lost, readDesign, resize, template } from "./design";
import { CUT, FREE, layoutOf, PAPERS, places, ROLL } from "./sheets";
import { columnsOf, hasHead, splitText, startOf, toTable, toText } from "./table";

const column = (at: number) => `Columna ${at}`;
const people = toTable(splitText("Nombre\tPuesto\tEmpresa\tCódigo\nAna López\tDirectora\tMaíz\tA-1\nLuis\t\t\tA-2"), true, column);

describe("lists", () => {
  it("tells names of columns from people", () => {
    expect(hasHead([["Nombre", "Puesto"], ["Ana", "Directora"]])).toBe(true);
    expect(hasHead([["Ana López", "Directora"], ["Luis", "Ventas"]])).toBe(false);
    expect(hasHead([["Ana López"], ["Luis Mora"]])).toBe(false);
  });
  it("skips what comes before the titles of a file", () => {
    const list = [["Folio", "Alumno"], ["1", "Ana"], ["2", "Luis"], ["3", "Eva"]];
    expect(startOf([["Escuela Benito Juárez"], ...list])).toEqual({ rows: list, head: true });
    expect(startOf([["Ana López"], ["Luis Mora"], ["Eva Paz"]]).head).toBe(false);
  });
  it("keeps semicolons and commas apart", () => {
    expect(splitText("a;b,c\n1;2,5")).toEqual([["a", "b,c"], ["1", "2,5"]]);
  });
  it("names every column once and drops empty ones", () => {
    expect(toTable([["Nombre", "", "nombre", ""], ["Ana", "", "Paz", "x"]], true, column).head).toEqual(["Nombre", "nombre 2", "Columna 3"]);
  });
  it("comes back the same from its text", () => {
    const table = { head: ["Nombre", "Nota"], rows: [["Ana", 'dijo "hola"\ty se fue'], ["Luis, hijo", "dos\nrenglones"]] };
    expect(toTable(splitText(toText(table)), true, column)).toEqual(table);
  });
  it("finds what each column is", () => {
    expect(columnsOf(["Folio", "Asistente", "Empresa"])).toEqual({ code: 0, name: 1, place: 2 });
    expect(columnsOf(["Columna 1", "Columna 2"])).toEqual({ name: 0, detail: 1 });
  });
});

describe("words", () => {
  it("fills the marks and drops what is empty", () => {
    expect(fillText("{nombre}\n{Puesto} · {EMPRESA}", people, 0)).toBe("Ana López\nDirectora · Maíz");
    expect(fillText("{Nombre}\n{Puesto} · {Empresa}\nHola", people, 1)).toBe("Luis\nHola");
    expect(fillText("Folio {###}", people, 1, 41)).toBe("Folio 042");
  });
  it("follows the columns of another list", () => {
    const made = template("clean", 100, 70, people.head, "#4b3fd0", { event: "" });
    const moved = follow(made, people.head, ["Invitado", "Mesa", "Escuela", "Folio"]);
    expect(lost(moved, ["Invitado", "Mesa", "Escuela", "Folio"])).toEqual([]);
  });
});

describe("designs", () => {
  it("stay inside every label, whatever its size", () => {
    for (const stock of [...CUT, ...FREE, ...ROLL])
      for (const id of [...BADGES, ...LABELS]) {
        const design = template(id, stock.width, stock.height, [...people.head, "Foto", "Precio"], "#4b3fd0", { event: "Congreso" });
        for (const item of design.items.filter(({ kind }) => kind !== "box")) {
          const where = `${id} ${stock.id} ${item.kind}`;
          expect(item.w > 0 && item.h > 0, where).toBe(true);
          expect(item.x >= -0.01 && item.y >= -0.01 && item.x + item.w <= stock.width + 0.02 && item.y + item.h <= stock.height + 0.02, where).toBe(true);
        }
      }
  });
  it("keep codes square when the label changes", () => {
    const qr = resize(template("side", 100, 50, people.head, "#4b3fd0", { event: "" }), 60, 90).items.find(({ kind }) => kind === "qr")!;
    expect(qr.w).toBeCloseTo(qr.h, 1);
  });
  it("come back from storage without anything strange", () => {
    const made = template("photo", 76, 101, people.head, "#4b3fd0", { event: "Hola" });
    expect(readDesign(JSON.parse(JSON.stringify(made)))).toEqual(made);
    expect(readDesign({ w: 50, h: 20, items: [{ kind: "image", src: "https://x.y/z.png" }, { kind: "script" }, { kind: "text", text: 4, size: "9" }] })?.items).toHaveLength(1);
    expect(readDesign("no")).toBeNull();
  });
});

describe("sheets", () => {
  it("fit on their paper and do not overlap", () => {
    for (const stock of CUT) {
      const layout = layoutOf(stock, "letter", false)!;
      const [wide, tall] = PAPERS[stock.sheet!.paper];
      const [x, y] = layout.at(layout.perPage - 1);
      expect(layout.at(0).every((edge) => edge > 0), stock.id).toBe(true);
      expect(x + stock.width < wide && y + stock.height < tall, stock.id).toBe(true);
      expect(stock.sheet!.gapX >= -0.01 && stock.sheet!.gapY >= -0.01, stock.id).toBe(true);
    }
    expect(layoutOf(CUT[0], "a4", false)!.at(0)[0]).toBeCloseTo(4.76, 1);
  });
  it("turn the paper when more fit", () => {
    const layout = layoutOf({ id: "x", name: "", width: 130, height: 60 }, "letter", false)!;
    expect(layout.page).toEqual([279.4, 215.9]);
    expect(layout.perPage).toBe(6);
    expect(layoutOf({ id: "x", name: "", width: 290, height: 290 }, "a4", false)).toBeNull();
  });
  it("repeat and skip places", () => expect(places([2, 0, 1], 2)).toEqual([null, null, 0, 0, 2]));
});

describe("bar codes", () => {
  it("have the length of the standard", () => {
    // Start, pairs, check and stop: 11 units each and 13 at the end.
    expect(bars("123456")!.size).toBe(11 * 5 + 13);
    expect(bars("AB12")!.size).toBe(11 * 6 + 13);
    expect(bars("ñ")).toBeNull();
  });
});
