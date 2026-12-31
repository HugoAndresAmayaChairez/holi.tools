import { readPage, type Tongue } from "../../lib/scan/read";
import { addTurn, type Item } from "../../lib/pdf/plan";
import { sense } from "../../lib/pdf/text";
import { count, LANG, t } from "../../lib/i18n";
import { $, bindSeg, el, store, toast } from "../ui";
import { blobOf, isScan, keepReading, pageKey, pageText, readingOf, shoot, unread } from "./readings";
import { app, busy, changed, docs, editItems, itemOf, set } from "./state";

/** Turn the pictures of scanned pages into text that can be searched, copied and edited. */
const TONGUE = "holi.pdf.tongue";
const saved = store.read<string>(TONGUE);
let tongue: Tongue = saved === "spa" || saved === "eng" || saved === "both" ? saved : LANG === "en" ? "eng" : "spa";
let state: { done: number; all: number; share: number; stop: boolean } | null = null;
export const reading = () => state;

const seg = bindSeg("tongue", (value) => {
  tongue = value as Tongue;
  store.write(TONGUE, tongue);
});

/* ---------- which pages are scans ---------- */
let looking: Promise<void> | null = null;
export function examine(): Promise<void> {
  looking ??= (async () => {
    for (const item of [...app.state.items]) {
      if (isScan(item) !== undefined || !docs.has(item.source)) continue;
      await pageText(item).catch(() => undefined);
    }
  })().finally(() => {
    looking = null;
    changed();
  });
  return looking;
}
export const pending = (items = app.state.items): Item[] => items.filter(unread);

async function readAt(item: Item, turn: number, dpi: number, progress: (share: number) => void) {
  const { canvas, size } = await shoot(item, dpi, turn);
  const pixels = { width: canvas.width, height: canvas.height };
  return { size, ...(await readPage(await blobOf(canvas, "image/png"), pixels, tongue, progress, true)) };
}
/** The turn that makes a page readable, when the way it is gives little more than loose letters. */
async function upright(item: Item, now: string): Promise<number> {
  if (sense(now) > 0.45) return item.turn;
  let best = { turn: item.turn, worth: 0 };
  for (const by of [0, 90, 270, 180]) {
    const turn = addTurn(item.turn, by);
    const { text } = await readAt(item, turn, 130, () => undefined);
    const worth = sense(text) * text.replace(/\s/g, "").length * (by ? 1 : 1.5);
    if (worth > best.worth) best = { turn, worth };
  }
  return best.turn;
}

/** False when it was stopped. */
export async function readAll(items = app.state.items): Promise<boolean> {
  await examine();
  const left = pending(items);
  if (!left.length || state) return !state;
  const own = (state = { done: 0, all: left.length, share: 0, stop: false });
  let straight = 0;
  changed();
  try {
    for (const item of left) {
      if (own.stop) return false;
      if (!docs.has(item.source)) continue;
      const key = pageKey(item);
      const tell = (share: number) => {
        own.share = share;
        changed();
      };
      let made = await readAt(item, item.turn, 240, tell);
      const turn = await upright(item, made.text);
      if (turn !== item.turn) {
        made = await readAt(item, turn, 240, tell);
        // Turned by hand meanwhile: that is what counts.
        if (itemOf(item.id)?.turn !== item.turn) continue;
        editItems([item.id], (one) => ({ ...one, turn }));
        straight++;
      }
      const { text, words, size } = made;
      // The lines of a table can make a word look as tall as its cell.
      const usual = words.map(({ height }) => height).sort((a, b) => a - b)[words.length >> 1] ?? 1;
      const fair = words.map((word) => {
        const most = Math.max(usual, (word.width * size.width) / Math.max(1, word.text.length * 0.36) / size.height);
        return word.height > Math.max(most, usual * 1.5) ? { ...word, y: word.y + (word.height - most) / 2, height: most } : word;
      });
      keepReading(key, { turn, page: size, text, words: fair });
      own.done++;
      own.share = 0;
      changed();
    }
    if (!app.state.settings.words) set({ words: true });
    app.saved = false;
    if (straight) toast(count(straight, "Enderezamos {0} página para leerla", "Enderezamos {0} páginas para leerlas"));
    return true;
  } finally {
    state = null;
    changed();
  }
}
const go = $<HTMLButtonElement>("#read-go");
go.addEventListener("click", async () => {
  if (state) {
    state.stop = true;
    return changed();
  }
  try {
    await readAll();
  } catch (error) {
    console.error(error);
    toast(t("No se pudo leer. Revisa tu conexión: la primera vez hay que bajar el lector."));
  }
});

/* ---------- the text ---------- */
async function textOf(item: Item): Promise<string> {
  const read = readingOf(item);
  if (read) return read.text;
  // Never the text under what was covered.
  if (isScan(item)) return "";
  const { pieces } = await pageText(item);
  return pieces.map(({ text, last }) => text + (last ? "\n" : "")).join("").trim();
}
export async function allText(): Promise<string> {
  const texts: string[] = [];
  for (const item of app.state.items) texts.push(await textOf(item));
  return texts.filter(Boolean).join("\n\n");
}
const box = $<HTMLTextAreaElement>("#read-text");
$("#read-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(box.value);
    toast(t("Copiado"));
  } catch {
    box.select();
  }
});
$("#read-save").addEventListener("click", async () => {
  const text = await allText();
  if (!text) return toast(t("Todavía no hay texto. Lee las páginas primero."));
  const { saveFile } = await import("../../lib/files");
  await saveFile(`${docs.get(app.state.items[0].source)?.name.replace(/\.[^.]+$/, "") ?? t("documento")}.txt`, new Blob(["\ufeff", text.replace(/\n/g, "\r\n")], { type: "text/plain" }));
});

let shown = "";
export function drawReader(): void {
  seg.set(tongue);
  if (!["read", "word", "hide"].includes(app.mode)) return;
  const { items } = app.state;
  const unseen = items.some((item) => isScan(item) === undefined);
  if (unseen && !busy()) void examine();
  const scans = items.filter((item) => isScan(item)).length;
  const left = pending().length;
  $("#read-note").textContent = !items.length ? "" : unseen ? t("Buscando escaneos…") : !scans ? t("Todas las páginas ya traen su texto: puedes copiarlo o guardarlo.") : count(scans, "{0} página es una imagen, sin texto dentro.", "{0} páginas son imágenes, sin texto dentro.");
  go.hidden = !state && !left;
  go.replaceChildren(el("span", {}, state ? (state.stop ? t("Deteniendo…") : t("Leyendo {0} de {1}… {2} %. Detener", Math.min(state.done + 1, state.all), state.all, Math.round(state.share * 100))) : count(left, "Leer {0} página", "Leer {0} páginas")));
  const item = itemOf(app.at);
  $("#read-box").hidden = !item || app.mode !== "read";
  if (item && app.mode === "read") {
    const key = `${pageKey(item)} ${readingOf(item)?.text.length} ${isScan(item)}`;
    if (key !== shown) {
      shown = key;
      void textOf(item).then((text) => {
        if (shown === key) box.value = text;
      }, () => (shown = ""));
    }
  }
  $("#word-scans").hidden = !left;
  $("#word-scans").textContent = count(left, "{0} página es un escaneo. La leemos antes de pasarla a Word.", "{0} páginas son escaneos. Las leemos antes de pasarlas a Word.");
}
