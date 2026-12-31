import { expect, it } from "vitest";
import type { Word } from "../pdf/bank";
import { flow } from "./flow";
import { office } from "./open";

/** Lines from top to bottom; the first letter tells the size: "#" large, "." at the edge of the page. */
const page = (...lines: string[]): Word[] =>
  lines.flatMap((line, row) => {
    const size = line[0] === "#" ? 24 : 12;
    let x = 50;
    return line.replace(/^#/, "").split(" ").map((text) => {
      const word = { text, x0: x, x1: x + text.length * 6, y: 60 + row * 16, size } as Word;
      x = word.x1 + 4;
      return word;
    });
  });

it("joins the lines of a paragraph and the words cut at the end", () => {
  expect(flow([page("La biblioteca abrió hace muchos años y recibe perso-", "nas todos los días, también en los fines de cada", "mes. Llegan temprano.")])).toBe(
    "La biblioteca abrió hace muchos años y recibe personas todos los días, también en los fines de cada mes. Llegan temprano.",
  );
});
it("leaves out running headings and page numbers, and keeps the titles", () => {
  const sheet = (at: number, words: string) => page("Historia de la ciudad", `#Capítulo ${at}`, `${words} era una tarde larga en la plaza del centro.`, `Página ${at} de 3`);
  expect(flow([sheet(1, "Primero"), sheet(2, "Luego"), sheet(3, "Al final")])).toBe(
    "Capítulo 1\n\nPrimero era una tarde larga en la plaza del centro.\n\nCapítulo 2\n\nLuego era una tarde larga en la plaza del centro.\n\nCapítulo 3\n\nAl final era una tarde larga en la plaza del centro.",
  );
});
it("keeps every item of a list apart", () => {
  expect(flow([page("Lleva estas cosas:", "1. Agua", "2. Pan", "• Un libro")])).toBe("Lleva estas cosas:\n\n1. Agua\n\n2. Pan\n\n• Un libro");
});
it("reads the paragraphs of a Word file", () => {
  expect(office("<w:body><w:p><w:r><w:t>Uno &amp; </w:t></w:r><w:r><w:t>dos</w:t></w:r></w:p><w:p><w:r><w:t>Tres</w:t></w:r></w:p></w:body>")).toBe("Uno & dos\n\nTres");
});
