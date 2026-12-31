import { Pdf } from "../chat/pdf";
import { BOLD, readFace, Typesetter, type Run } from "../chat/type";
import { count, LANG, LOCALE, t } from "../i18n";
import type { Block, Paper } from "./blocks";
import { bits, type Change, type Row } from "./diff";

const FAMILY = 'Onest, system-ui, -apple-system, "Segoe UI", "Noto Sans", sans-serif';
const PICTURES = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const canvas = (width: number, height: number) => {
  const made = Object.assign(document.createElement("canvas"), { width, height });
  return made.getContext("2d", { willReadFrequently: true })!;
};
const fontOf = (size: number, style: number) => `${style & BOLD ? 700 : 400} ${size}px ${FAMILY}`;

/** Letters our font does not have, as the browser draws them. */
function stamp(words: string, size: number, style: number, width: number) {
  if (!size) {
    const pen = canvas(100, 100);
    pen.font = `80px ${PICTURES}`;
    pen.textAlign = "center";
    pen.fillText(words, 50, 78, 100);
    return { pixels: pen.getImageData(0, 0, 100, 100), color: true, rise: 0 };
  }
  const pen = canvas(Math.max(1, Math.ceil((width + size * 0.4) * 3)), Math.ceil(size * 5.1));
  pen.scale(3, 3);
  pen.font = fontOf(size, style);
  pen.fillText(words, size * 0.2, size * 1.2, width + 0.5);
  return { pixels: pen.getImageData(0, 0, pen.canvas.width, pen.canvas.height), color: false, rise: size * 1.2 };
}

const INK = "#17151f";
const QUIET = "#5d596b";
const LOOK = {
  "=": { ink: INK, ground: "" },
  "-": { ink: "#a5230b", ground: "#fde3dd" },
  "+": { ink: "#0b5a2c", ground: "#d8f3df" },
  move: { ink: "#3a2fb0", ground: "#e7e5fb" },
  label: { ink: QUIET, ground: "" },
} as const;
type Look = keyof typeof LOOK;
interface Atom {
  runs: Run[];
  width: number;
  look: Look;
  style: number;
  space: boolean;
  /** Start on a new line before it. */
  turn?: boolean;
}

export interface Report {
  a: Paper;
  b: Paper;
  rows: Row[];
  list: Change[];
  /** Leave out what is the same. */
  only: boolean;
}
export async function makeReport({ a, b, rows, list, only }: Report): Promise<Blob> {
  const faces = await Promise.all(
    [400, 700].map(async (weight) => {
      const answer = await fetch(`/fonts/onest-${weight}.ttf`);
      if (!answer.ok) throw new Error("Font");
      return readFace(new Uint8Array(await answer.arrayBuffer()));
    }),
  );
  const pad = canvas(1, 1);
  const type = new Typesetter([faces[0], faces[1]], (text, style) => {
    pad.font = fontOf(100, style);
    return pad.measureText(text).width / 100;
  });
  const letter = /^(en-US|en-CA|es-MX|es-CO|es-CL|es-US|fr-CA)$/i.test(navigator.language);
  const [WIDTH, HEIGHT] = letter ? [612, 792] : [595.3, 841.9];
  const SIDE = 60;
  const ROOM = WIDTH - SIDE * 2;
  const SIZE = 10.5;
  const LEAD = 16;

  /** What to draw on each page, to know how many there are before writing the first. */
  type Draw = Parameters<Pdf["page"]>[2];
  const pages: Draw[][] = [[]];
  let y = 64;
  const need = (tall: number) => {
    if (y + tall <= HEIGHT - 58) return;
    pages.push([]);
    y = 64;
  };
  const put = (draw: Draw) => pages.at(-1)!.push(draw);

  const atoms = (text: string, look: Look, style = 0): Atom[] =>
    text.replace(/\t/g, "   |   ").split(/(\n|\s+)/).filter(Boolean).map((bit): Atom => {
      if (bit === "\n") return { runs: [], width: 0, look, style, space: true, turn: true };
      if (!bit.trim()) return { runs: [], width: type.width(" ", style) * bit.replace(/[^ ]/g, "").length || type.width(" ", style), look, style, space: true };
      const [found] = type.lines(bit, Infinity, style);
      return { runs: found?.runs ?? [], width: found?.width ?? 0, look, style, space: false };
    });
  function write(list: Atom[], size = SIZE, lead = LEAD, indent = 0): void {
    const room = (ROOM - indent) / size;
    let row: Atom[] = [];
    let used = 0;
    const end = () => {
      while (row.at(-1)?.space) row.pop();
      need(lead);
      const base = y + size;
      let x = SIDE + indent;
      const parts = row;
      const start = x;
      put((pen) => {
        x = start;
        // The colour behind runs unbroken through the spaces of the same change.
        for (let at = 0; at < parts.length; ) {
          let to = at;
          let wide = 0;
          while (to < parts.length && parts[to].look === parts[at].look) wide += parts[to++].width * size;
          const { ink, ground } = LOOK[parts[at].look];
          if (ground) {
            pen.box(x - 1, base - size * 0.93, wide + 2, size * 1.28, 2, ground);
            if (parts[at].look === "+") pen.box(x, base + size * 0.17, wide, 0.7, 0, ink);
          }
          x += wide;
          at = to;
        }
        x = start;
        for (const { runs, width, look, style } of parts) {
          const { ink } = LOOK[look];
          for (const run of runs) {
            const left = x + run.x * size;
            if (run.kind === "text") pen.text(left, base, run.text, size, style, ink);
            else if (run.kind === "emoji") pen.emoji(left, base, run.text, size);
            else pen.drawn(left, base, run.width * size, run.text, size, style, ink);
          }
          if (look === "-") pen.box(x, base - size * 0.3, width * size, 0.7, 0, ink);
          x += width * size;
        }
      });
      y += lead;
      row = [];
      used = 0;
    };
    for (let from = 0; from < list.length; ) {
      if (list[from].turn) {
        end();
        from++;
        continue;
      }
      // A word and the comma that was added to it stay together.
      let to = from + 1;
      while (!list[from].space && to < list.length && !list[to].space) to++;
      const unit = list.slice(from, to);
      const wide = unit.reduce((sum, one) => sum + one.width, 0);
      from = to;
      if (used + wide > room && row.length) {
        if (unit[0].space) continue;
        end();
      }
      if (unit[0].space && !row.length) continue;
      if (wide <= room) {
        row.push(...unit);
        used += wide;
        continue;
      }
      // Longer than a line, such as an address: it is cut.
      for (const one of unit) {
        const text = one.runs.map((run) => run.text).join("");
        for (const line of type.lines(text, room, one.style)) {
          if (used + line.width > room && row.length) end();
          row.push({ ...one, runs: line.runs, width: line.width });
          used += line.width;
        }
      }
    }
    if (row.length) end();
  }

  write(atoms(t("Comparación de versiones"), "=", BOLD), 20, 30);
  write(atoms(t("Anterior: {0}", a.name), "="), 10.5, 16);
  write(atoms(t("Nueva: {0}", b.name), "="), 10.5, 16);
  y += 8;
  const sum = (kind: Change["kind"]) => list.filter((one) => one.kind === kind).length;
  write(atoms(list.length ? count(list.length, "{0} cambio", "{0} cambios") : t("No hay diferencias en el texto."), "=", BOLD), 12, 19);
  const totals = ([["swap", "=", "{0} cambiado", "{0} cambiados"], ["add", "+", "{0} agregado", "{0} agregados"], ["del", "-", "{0} quitado", "{0} quitados"], ["move", "move", "{0} movido", "{0} movidos"]] as const).filter(([kind]) => sum(kind));
  write(totals.flatMap(([kind, look, one, many], at) => [...(at ? atoms("    ", "=") : []), ...atoms(count(sum(kind), one, many), look)]), 10.5, 18);
  y += 6;
  const rule = (at: number) => put((pen) => pen.box(SIDE, at, ROOM, 0.7, 0, "#cfccda"));
  rule(y);
  y += 18;

  let skipped = 0;
  const skip = () => {
    if (skipped) write(atoms(`··· ${count(skipped, "{0} párrafo igual", "{0} párrafos iguales")} ···`, "label"), 9, 20);
    skipped = 0;
  };
  for (const row of rows) {
    if (only && row.kind === "same") {
      skipped++;
      continue;
    }
    skip();
    const side = row.b.length ? b : a;
    const first: Block = side.blocks[(row.b.length ? row.b : row.a)[0]];
    const moved = row.twin !== undefined;
    const small = moved ? t(row.kind === "del" ? "Movido a otro lugar" : "Movido, estaba en otro lugar") : first.margin ? t("Encabezado o pie de página") : "";
    if (small) {
      need(12 + LEAD);
      write(atoms(small, moved ? "move" : "label"), 8.5, 14);
    }
    const before = row.number ? a.blocks[row.a[0]].label : "";
    const label = [...(before ? [...atoms(before, "-"), ...atoms(" ", "=")] : []), ...(first.label ? [...atoms(first.label, row.kind === "add" && !moved ? "+" : row.kind === "del" && !moved ? "-" : row.number ? "+" : "label"), ...atoms(" ", "=")] : [])];
    const gap: Atom = { runs: [], width: 0.3, look: "=", style: 0, space: true };
    const text = bits(row, a.blocks, b.blocks, "both").flatMap(({ op, text }, at, all) => [
      ...(op === "+" && all[at - 1]?.op === "-" && !/\s$/.test(all[at - 1].text) ? [gap] : []),
      ...atoms(text, moved && op === "=" ? "move" : op, first.title ? BOLD : 0),
    ]);
    if (first.title) y += 4;
    write([...label, ...text]);
    y += 7;
  }
  skip();

  const pdf = new Pdf([faces[0], faces[1]], stamp);
  const day = new Intl.DateTimeFormat(LOCALE, { dateStyle: "long" }).format(new Date());
  const foot = t("Comparado con Holi el {0}. Solo compara el texto.", day);
  pages.forEach((draws, at) =>
    pdf.page(WIDTH, HEIGHT, (pen) => {
      draws.forEach((draw) => draw(pen));
      pen.text(SIDE, HEIGHT - 34, foot, 8, 0, QUIET);
      const place = t("Página {0} de {1}", at + 1, pages.length);
      pen.text(WIDTH - SIDE - type.width(place) * 8, HEIGHT - 34, place, 8, 0, QUIET);
    }),
  );
  return pdf.finish(t("Comparación de versiones"), LANG);
}
