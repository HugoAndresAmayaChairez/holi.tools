import { COVER } from "../../lib/pdf/ink";
import { turnRect, type Item, type Mark, type Rect } from "../../lib/pdf/plan";
import { find, KINDS, LOOSE, wanted, type Kind } from "../../lib/pdf/text";
import { snug } from "../../lib/pdf/snug";
import type { Word } from "../../lib/scan/pdf";
import { count, t } from "../../lib/i18n";
import { $, toast } from "../ui";
import { measure } from "./ink";
import { readAll, reading } from "./reader";
import { coversOf, greyOf, pageLetters, pageText, readBefore, wordless } from "./readings";
import { app, busy, changed, docs, put } from "./state";

/** Cover private data by hand, by looking for a text or by its shape. */
const query = $<HTMLInputElement>("#hide-text");
const form = $<HTMLFormElement>("#hide-find");
const kinds = $("#hide-kinds");
let looking = "";

const holds = (outer: Rect, inner: Rect) => outer.x <= inner.x + 0.004 && outer.y <= inner.y + 0.004 && outer.x + outer.width >= inner.x + inner.width - 0.004 && outer.y + outer.height >= inner.y + inner.height - 0.004;

/** From the top to the foot of a word. The line of a crooked scan is much taller than its words; one without tall letters is lower than its line. */
const around = ({ y, height, own = { y, height } }: Word, tall: number) => {
  const bottom = own.y + own.height;
  return { top: (bottom - Math.max(own.height, height * 0.6)) * tall, bottom: bottom * tall };
};
/** Boxes on a page, in fractions of it as the file shows it. */
async function boxesOn(item: Item, pattern: RegExp, loose: RegExp): Promise<Rect[][]> {
  const text = await pageLetters(item).catch((error) => (console.warn(error), pageText(item)));
  const found = find(text, pattern, measure);
  // In a scan, the words that were read in it.
  const reading = readBefore(item);
  if (!reading) return found;
  const { page, words, turn } = reading;
  const pieces = words.map((word, at) => ({
    text: `${word.text} `, x: word.x * page.width, y: (word.y + word.height * 0.8) * page.height, dx: 1, dy: 0, width: word.width * page.width, size: word.height * page.height * 0.8,
    font: "", family: "sans-serif", last: !words[at + 1] || Math.abs(words[at + 1].y - word.y) > word.height / 2, whole: around(word, page.height),
  }));
  const read = find({ size: page, pieces }, loose, measure);
  if (!read.length) return found;
  const picture = await greyOf(item, turn);
  return [...found, ...read.map((boxes) => boxes.map((box) => turnRect(snug(picture, box), -turn)))];
}
async function coverAll(pattern: RegExp, name: string, loose = pattern) {
  if (looking || busy()) return;
  looking = name;
  changed();
  const news = new Map<string, Mark[]>();
  let hits = 0;
  let again = 0;
  let scans = 0;
  let read = 0;
  try {
    for (const item of app.state.items) {
      if (!docs.has(item.source)) continue;
      const found = await boxesOn(item, pattern, loose).catch(() => null);
      if (!found || (wordless(item) && !readBefore(item))) scans++;
      else if (wordless(item)) read++;
      const there = coversOf(item).map((mark) => turnRect(mark, -mark.turn));
      const marks: Mark[] = [];
      for (const boxes of found ?? []) {
        const fresh = boxes.filter((box) => ![...there, ...marks].some((other) => holds(other, box)));
        if (fresh.length) hits++;
        else again++;
        marks.push(...fresh.map((box) => ({ id: crypto.randomUUID(), art: COVER, turn: 0, ...box })));
      }
      if (marks.length) news.set(item.id, marks);
    }
  } finally {
    looking = "";
  }
  if (news.size) {
    const first = app.state.items.find((item) => news.has(item.id))!;
    if (!news.has(app.at)) app.at = first.id;
    put({ items: app.state.items.map((item) => (news.has(item.id) ? { ...item, marks: [...item.marks, ...news.get(item.id)!] } : item)) });
  }
  changed();
  const rest = scans ? ` ${count(scans, "{0} página es un escaneo: ahí búscalo tú.", "{0} páginas son escaneos: ahí búscalo tú.")}` : read ? ` ${t("En los escaneos puede faltar algo: revisa cada página.")}` : "";
  if (hits) toast(`${count(hits, "Tapamos {0} coincidencia", "Tapamos {0} coincidencias")}, ${count(news.size, "en {0} página.", "en {0} páginas.")}${rest}`);
  else toast((again ? t("Ya estaba tapado.") : t("No lo encontramos en el texto.")) + rest);
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  const pattern = wanted(query.value);
  if (pattern) void coverAll(pattern, "text");
});
kinds.addEventListener("click", (event) => {
  const { value } = (event.target as Element).closest("button") ?? {};
  if (value) void coverAll(KINDS[value as Kind], value, LOOSE[value as Kind]);
});
$("#hide-none").addEventListener("click", () => put({ items: app.state.items.map((item) => (coversOf(item).length ? { ...item, marks: item.marks.filter((mark) => mark.art !== COVER) } : item)) }));

const unseen = () => app.state.items.filter((item) => wordless(item) && !readBefore(item));
$("#hide-read").addEventListener("click", async () => {
  try {
    if (await readAll(unseen())) toast(t("Listo, ya puedes buscar también en los escaneos"));
  } catch (error) {
    console.error(error);
    toast(t("No se pudo leer. Revisa tu conexión: la primera vez hay que bajar el lector."));
  }
});

export function drawCovers(): void {
  const open = app.state.items.length > 0 && !looking;
  $<HTMLButtonElement>("#hide-go").disabled = !open;
  kinds.querySelectorAll("button").forEach((button) => {
    button.disabled = !open;
    button.classList.toggle("wait", looking === button.value);
  });
  const pages = app.state.items.filter((item) => coversOf(item).length);
  const all = pages.reduce((sum, item) => sum + coversOf(item).length, 0);
  const blind = unseen().length;
  const read = $<HTMLButtonElement>("#hide-read");
  const state = reading();
  read.hidden = !blind && !state;
  read.disabled = !!state;
  read.textContent = state ? t("Leyendo {0} de {1}…", Math.min(state.done + 1, state.all), state.all) : count(blind, "Leer {0} escaneo para buscar en él", "Leer {0} escaneos para buscar en ellos");
  $("#hide-scan").hidden = !app.state.items.some(wordless);
  $("#hide-sum").hidden = !all || app.mode !== "hide";
  $("#hide-count").textContent = `${count(all, "{0} zona tapada", "{0} zonas tapadas")}, ${count(pages.length, "en {0} página", "en {0} páginas")}`;
}
