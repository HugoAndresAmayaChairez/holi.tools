import { describe, expect, it } from "vitest";
import { fromText, settleMargins, unlabel } from "./blocks";
import { changes, compare, compareText, type Rules } from "./diff";
import { inOrder } from "./order";
import { fromPages } from "./pages";

/** [-old-]{+new+}, the way people read it. */
const show = (a: string, b: string, rules?: Rules) =>
  compareText(a, b, rules)
    .map((span) => (span.op === "=" ? b.slice(...span.b) : span.op === "-" ? `[-${a.slice(...span.a)}-]` : `{+${b.slice(...span.b)}+}`))
    .join("");
const run = (a: string, b: string, rules?: Rules) => {
  const [one, two] = [fromText(a), fromText(b)];
  const rows = compare(one, two, rules);
  return { rows, list: changes(rows, one, two), kinds: rows.map((row) => row.kind).join(" ") };
};

describe("words", () => {
  it.each([
    ["El plazo es de 30 días.", "El plazo es de 45 días.", "El plazo es de [-30-]{+45+} días."],
    ["Pagará $1,500.00 al mes", "Pagará $1,650.00 al mes", "Pagará [-$1,500.00-]{+$1,650.00+} al mes"],
    ["El arrendador podrá entrar", "El arrendador no podrá entrar", "El arrendador {+no +}podrá entrar"],
    ["El arrendador no podrá entrar", "El arrendador podrá entrar", "El arrendador [-no -]podrá entrar"],
    ["agua, luz y gas", "agua, luz, internet y gas", "agua, luz{+, internet+} y gas"],
    ["Termina aquí", "Termina aquí y ahora", "Termina aquí{+ y ahora+}"],
    ["a partir del plazo, de forma", "a partir del plazo de forma", "a partir del plazo[-,-] de forma"],
    ["uno", "dos", "[-uno-]{+dos+}"],
  ])("%s → %s", (a, b, wanted) => expect(show(a, b)).toBe(wanted));
  it("ignores spaces, line breaks and the shape of quotes", () => {
    expect(compareText("“El  Cliente” – sí", '"El\nCliente" - sí').every((span) => span.op === "=")).toBe(true);
  });
  it("can leave out case and punctuation", () => {
    const same = (rules: Rules) => compareText("El PAGO, mensual.", "El pago mensual", rules).every((span) => span.op === "=");
    expect(same({})).toBe(false);
    expect(same({ noCase: true })).toBe(false);
    expect(same({ noCase: true, noMarks: true })).toBe(true);
  });
  it("joins stretches with little in common", () => {
    expect(show("Se entregará a la firma de este contrato", "Se devolverá a los 30 días de este contrato")).toBe("Se [-entregará a la firma-]{+devolverá a los 30 días+} de este contrato");
  });
});

describe("any pair of texts", () => {
  it("gives back both, whole", () => {
    let seed = 7;
    const next = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    const words = ["pago", "de", "la", "renta", ",", ".", "30", "días", "no", "el", "$5,000", "mes", "\n"];
    const text = () => Array.from({ length: next(24) }, () => words[next(words.length)] + (next(5) ? " " : "")).join("");
    const flat = (value: string) => value.replace(/\s+/g, "");
    for (let turn = 0; turn < 3000; turn++) {
      const [a, b] = [text(), text()];
      const spans = compareText(a, b);
      let [x, y] = [0, 0];
      for (const span of spans) {
        expect(span.a[0]).toBe(x);
        expect(span.b[0]).toBe(y);
        [x, y] = [span.a[1], span.b[1]];
        if (span.op === "=") expect(flat(a.slice(...span.a))).toBe(flat(b.slice(...span.b)));
        if (span.op === "-") expect(span.b[0]).toBe(span.b[1]);
        if (span.op === "+") expect(span.a[0]).toBe(span.a[1]);
      }
      expect([x, y]).toEqual([a.length, b.length]);
    }
  });
  it("keeps every paragraph once, in order", () => {
    let seed = 11;
    const next = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    const parts = ["El pago de la renta será mensual y puntual", "La renta será anual", "Las partes firman por duplicado este contrato", "Nota", "Nota", "El inmueble se entrega limpio y pintado", "Fin"];
    for (let turn = 0; turn < 500; turn++) {
      const make = () => fromText(Array.from({ length: next(9) }, () => parts[next(parts.length)]).join("\n"));
      const [a, b] = [make(), make()];
      const rows = compare(a, b);
      expect(rows.flatMap((row) => row.a)).toEqual(a.map((_, at) => at));
      expect(rows.flatMap((row) => row.b)).toEqual(b.map((_, at) => at));
    }
  });
});

const LEASE = `CONTRATO DE ARRENDAMIENTO
PRIMERA. El arrendador entrega el departamento en buen estado y con los servicios pagados.
SEGUNDA. La renta mensual será de $9,500.00, que se pagará dentro de los primeros cinco días del mes.
TERCERA. El arrendatario entrega un depósito igual a un mes de renta, que se devolverá al terminar.
CUARTA. Queda prohibido subarrendar el inmueble sin permiso escrito del arrendador.`;

describe("paragraphs", () => {
  it("sees nothing where there is nothing", () => {
    expect(run(LEASE, LEASE).kinds).toBe("same same same same same");
    expect(run("", "").rows).toEqual([]);
  });
  it("does not count the numbers that a new clause pushes", () => {
    const after = LEASE.replace("SEGUNDA. La", "SEGUNDA. El inquilino podrá tener una mascota pequeña.\nTERCERA. La").replace("TERCERA. El arrendatario", "CUARTA. El arrendatario").replace("CUARTA. Queda", "QUINTA. Queda");
    const { list, kinds, rows } = run(LEASE, after);
    expect(kinds).toBe("same same add same same same");
    expect(rows.filter((row) => row.number).length).toBe(3);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "add", after: "El inquilino podrá tener una mascota pequeña." });
  });
  it("points out amounts, dates and terms", () => {
    const { list } = run(LEASE, LEASE.replace("$9,500.00", "$10,200.00").replace("cinco días", "tres días").replace("permiso escrito", "permiso previo"));
    expect(list.map(({ before, after, figure }) => [before, after, figure])).toEqual([["$9,500.00", "$10,200.00", true], ["cinco", "tres", true], ["escrito", "previo", false]]);
  });
  it("finds a clause that changed place, and what changed in it", () => {
    const lines = LEASE.split("\n");
    const { list, rows } = run(LEASE, [lines[0], lines[4].replace("escrito", "firmado"), lines[1], lines[2], lines[3]].join("\n"));
    expect(list.map(({ kind }) => kind)).toEqual(["move", "swap"]);
    expect(rows.filter((row) => row.twin !== undefined)).toHaveLength(2);
  });
  it("sees a paragraph that was split, or joined, as the same text", () => {
    const split = LEASE.replace("pagados.", "pagados.\n").replace(", que se pagará", "\nque se pagará");
    const { rows } = run(LEASE, split);
    expect(rows.some((row) => row.a.length === 1 && row.b.length === 2)).toBe(true);
    expect(run(split, LEASE).rows.some((row) => row.a.length === 2 && row.b.length === 1)).toBe(true);
  });
  it("does not marry paragraphs that only share small words", () => {
    expect(run("El pago de la renta se hará por transferencia", "La entrega de las llaves se programa por teléfono").kinds).toBe("del add");
  });
  it("is quick with long documents", () => {
    const long = Array.from({ length: 2500 }, (_, at) => `Párrafo ${at} con texto propio sobre el tema ${at * 7} y sus detalles.`);
    const other = long.map((line, at) => (at % 9 ? line : line.replace("detalles", "anexos")));
    other.splice(700, 40);
    const start = performance.now();
    const { list } = run(long.join("\n"), other.join("\n"));
    expect(performance.now() - start).toBeLessThan(4000);
    expect(list.length).toBeGreaterThan(200);
  });
});

describe("labels", () => {
  it.each([
    ["1. Objeto", "1.", "Objeto"], ["1.2 Pagos", "1.2", "Pagos"], ["5.5 millones de pesos", "", "5.5 millones de pesos"], ["a) Agua", "a)", "Agua"],
    ["PRIMERA.- Objeto", "PRIMERA.-", "Objeto"], ["Cláusula Décima Primera. Pena", "Cláusula Décima Primera.", "Pena"], ["Primera vez que", "", "Primera vez que"],
    ["30 días", "", "30 días"], ["• Punto", "•", "Punto"], ["2026 fue", "", "2026 fue"], ["Artículo 5. Multas", "Artículo 5.", "Multas"], ["(ii) Luz", "(ii)", "Luz"],
  ])("%s", (text, label, rest) => expect(unlabel(text)).toEqual({ label, text: rest }));
});

describe("plain text", () => {
  it("joins lines cut to a fixed width", () => {
    const cut = "El arrendador entrega el departamento en buen estado y con\nlos servicios pagados hasta el día de la firma del contrato\nque suscriben las partes en esta ciudad.\n\nLa renta mensual será de nueve mil quinientos pesos, que se\npagará dentro de los primeros cinco días de cada mes en la\ncuenta que indique el arrendador, sin necesidad de aviso o\nrequerimiento previo.";
    expect(fromText(cut)).toHaveLength(2);
    expect(fromText("uno\ndos\ntres")).toHaveLength(3);
  });
});

describe("headers", () => {
  it("are recognised in a PDF of one page thanks to the other version", () => {
    const text = [{ label: "", text: "Contrato 18" }, { label: "", text: "Uno" }];
    expect(settleMargins(text, [{ label: "", text: "Uno" }, { label: "", text: "Contrato 18", margin: true }]).map((block) => [block.text, !!block.margin])).toEqual([["Uno", false], ["Contrato 18", true]]);
    expect(settleMargins(text, text)).toBe(text);
  });
});

describe("which one is older", () => {
  const file = (name: string, lastModified = 0) => ({ name, lastModified });
  it.each([
    [["contrato v2.docx", "contrato v1.docx"], "contrato v1.docx"],
    [["Contrato (1).docx", "Contrato.docx"], "Contrato.docx"],
    [["Contrato final.pdf", "Contrato.pdf"], "Contrato.pdf"],
    [["convenio versión 10.docx", "convenio versión 9.docx"], "convenio versión 9.docx"],
  ])("%j", (names, first) => expect(inOrder(names.map((name) => file(name)))[0].name).toBe(first));
  it("looks at the date when the names say nothing", () => {
    expect(inOrder([file("a.pdf", 20), file("b.pdf", 10)])[0].name).toBe("b.pdf");
  });
});

describe("paragraphs of a PDF", () => {
  /** Lines of words six points wide per letter, as a page would have them. */
  const page = (lines: [text: string, y: number, x?: number][]) =>
    lines.flatMap(([text, y, x = 60]) => [...text.matchAll(/\S+/g)].map((word) => ({ text: word[0], x0: x + word.index * 6, x1: x + (word.index + word[0].length) * 6, y, size: 11 })));
  const full = "El arrendatario pagará la renta dentro de los primeros cinco días de cada mes";
  it("joins the lines of a paragraph, also across pages, and leaves out what repeats", () => {
    const head = "Contrato 18 de arrendamiento";
    const blocks = fromPages(
      [
        page([[head, 30], ["PRIMERA. Objeto del contrato.", 80], [full, 110], [full.replace("cada mes", "obliga-"), 124], ["ciones varias.", 138], [full, 168], ["1", 770]]),
        page([[head, 30], [full.toLowerCase(), 80], ["y nada más.", 94], ["2", 770]]),
      ],
      [792, 792],
    );
    expect(blocks.map(({ text }) => text)).toEqual(["Objeto del contrato.", `${full} ${full.replace("cada mes", "obligaciones")} varias.`, `${full} ${full.toLowerCase()} y nada más.`, head]);
    expect(blocks[0]).toMatchObject({ label: "PRIMERA.", page: 1 });
    expect(blocks.at(-1)!.margin).toBe(true);
  });
  it("puts together the cells of a table that take two lines", () => {
    const blocks = fromPages([page([["Primer mes de", 80], ["$12,500.00", 80, 220], ["renta", 93], ["Depósito", 120], ["$12,500.00", 120, 220]])]);
    expect(blocks.map(({ text }) => text)).toEqual(["Primer mes de renta\t$12,500.00", "Depósito\t$12,500.00"]);
  });
  it("reads two columns one after the other", () => {
    const lines = Array.from({ length: 10 }, (_, at): [string, number][] => [["la parte uno acepta todo esto", 80 + at * 14], ["party one accepts all of this", 80 + at * 14]]);
    const words = lines.flatMap(([left, right]) => [...page([[...left, 40]]), ...page([[...right, 320]])]);
    const text = fromPages([words]).map((block) => block.text).join(" ");
    expect(text.indexOf("party")).toBeGreaterThan(text.lastIndexOf("parte"));
  });
});
