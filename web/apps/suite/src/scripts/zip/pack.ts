import { count, LANG, t, type Text } from "../../lib/i18n";
import { saveFile } from "../../lib/files";
import { bytes } from "../../lib/image/plan";
import { leave } from "../../lib/pass";
import { pathOf as page } from "../../lib/site";
import { fileKind, TASKS, toolOf, type FileKind } from "../../lib/tasks";
import { cut } from "../../lib/zip/ask";
import { baseName, isArchive, safeName, unique, wordFits, type Format, type Level, type Recipe } from "../../lib/zip/plan";
import { takeFiles } from "../files";
import { pathOf } from "../folders";
import { startWith } from "../start";
import { glyph } from "../tasks";
import { $, bindSeg, bindToggle, el, line, toast } from "../ui";
import { busy, carry, stopped, why, zipper } from "./shared";

interface Item {
  path: string;
  file: File;
}
let items: Item[] = [];
let done: { files: File[]; from: number } | null = null;
let format: Format = "zip";
let level: Level = "normal";
let hide = true;
let named = false;

const word = $<HTMLInputElement>("#word");
const part = $<HTMLSelectElement>("#part");
const own = $<HTMLInputElement>("#own");
const name = $<HTMLInputElement>("#name");
const go = $<HTMLButtonElement>("#go");
const weigh = (list: Item[]) => list.reduce((total, { file }) => total + file.size, 0);
const partSize = () => Math.round((part.value === "own" ? Math.max(1, own.valueAsNumber || 1) : Number(part.value)) * 1e6);

/** What sits at the top: loose files and whole folders. */
function tops(): Map<string, Item[]> {
  const all = new Map<string, Item[]>();
  for (const item of items) {
    const cut = item.path.indexOf("/");
    const key = cut < 0 ? item.path : item.path.slice(0, cut + 1);
    const list = all.get(key);
    if (list) list.push(item);
    else all.set(key, [item]);
  }
  return all;
}
function suggest(): string {
  const [[first] = [""], ...rest] = [...tops().keys()].map((key) => [key]);
  if (rest.length) return t("archivos");
  return first.endsWith("/") ? first.slice(0, -1) : baseName(first);
}
function changed() {
  done = null;
  if (!named) name.value = items.length ? suggest() : "";
  draw();
}
function add(files: File[]) {
  if (!items.length && files.every((file) => isArchive(file.name) && !pathOf(file).includes("/"))) {
    toast(t("Ya está comprimido. ¿Quieres abrirlo?"), { name: t("Abrir"), run: () => void leave(files).then(() => (location.href = page("unzip", LANG)), console.error) });
  }
  const all = [...items, ...files.map((file) => ({ path: pathOf(file), file }))];
  const paths = unique(all.map(({ path }) => path));
  items = all.map(({ file }, at) => ({ path: paths[at], file }));
  changed();
}

/* ---------- drawing ---------- */
const FOLDER = "M3.500 7a2 2 0 0 1 2-2h4l2 2.500h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z";
function drawList() {
  const rows = [...tops()];
  $("#list").replaceChildren(...rows.slice(0, 500).map(([key, list]) => {
    const folder = key.endsWith("/");
    const label = folder ? key.slice(0, -1) : key;
    const mark = el("span", { class: "blank" }, folder ? "" : (/\.([^.]{1,4})$/.exec(key)?.[1].toUpperCase() ?? ""));
    if (folder) mark.append(line(FOLDER, 26));
    const remove = el("button", { type: "button", class: "x", "aria-label": t("Quitar {0}", label), onclick: () => {
      const gone = new Set(list);
      items = items.filter((item) => !gone.has(item));
      changed();
    } });
    remove.append(line("M6 6l12 12M18 6L6 18", 18));
    return el("div", { class: "ph still" },
      el("div", {}, mark, el("span", {}, el("b", { title: label }, label), el("small", {}, [folder && count(list.length, "{0} archivo", "{0} archivos"), bytes(weigh(list))].filter(Boolean).join(" · ")))), remove);
  }), rows.length > 500 ? el("p", { class: "note" }, t("Y {0} más", rows.length - 500)) : "");
}
/** Photos, videos and PDFs hardly shrink in a ZIP; the tools made for them do it. */
const LIGHTER: [kind: FileKind, task: string, one: Text, many: Text][] = [
  ["image", "image-light", "Hacer más ligera {0} foto", "Hacer más ligeras {0} fotos"],
  ["video", "video-light", "Hacer más ligero {0} video", "Hacer más ligeros {0} videos"],
  ["pdf", "pdf-compress", "Hacer más ligero {0} PDF", "Hacer más ligeros {0} PDF"],
];
function lighter(): HTMLElement | null {
  const total = weigh(items);
  const offers = LIGHTER.flatMap(([kind, id, one, many]) => {
    const list = items.filter(({ file }) => fileKind(file) === kind);
    const task = TASKS.find((item) => item.id === id);
    if (!task || weigh(list) < Math.max(5e5, total * 0.2)) return [];
    return [el("button", { type: "button", class: "mi", onclick: () => void carry(list.map(({ file }) => file), task, true).catch((error) => {
      console.error(error);
      toast(t("No pudimos llevar los archivos."));
    }) }, glyph(toolOf(task), 36), el("b", {}, count(list.length, one, many)))];
  });
  if (!offers.length) return null;
  return el("div", { class: "lighter" }, el("h2", {}, t("¿Quieres que pese menos?")), el("p", { class: "note" }, t("Las fotos, los videos y los PDF casi no bajan en un ZIP. Con estas herramientas sí.")), ...offers);
}
function drawSum() {
  const box = $("#sum");
  $("#start").hidden = !!items.length;
  box.hidden = !items.length;
  if (!items.length) return;
  const total = weigh(items);
  const bar = (label: string, size: number, of: number, tone: string) =>
    el("div", { class: `bar-row ${tone}` }, el("span", {}, label), el("i", { style: `--w:${Math.max(2, Math.min(100, (size / (of || 1)) * 100))}%` }), el("b", {}, bytes(size)));
  if (!done) {
    box.replaceChildren(
      el("p", { class: "big" }, bytes(total)),
      el("p", { class: "note" }, count(items.length, "{0} archivo listo para comprimir", "{0} archivos listos para comprimir")),
      lighter() ?? "",
    );
    return;
  }
  const { files, from } = done;
  const size = files.reduce((all, file) => all + file.size, 0);
  const less = Math.round((1 - size / (from || 1)) * 100);
  const most = Math.max(from, size);
  box.replaceChildren(
    el("p", { class: "big" }, less >= 1 ? t("{0} % menos", less) : t("Listo")),
    el("div", { class: "bars" }, bar(t("Antes"), from, most, "old"), bar(t("Ahora"), size, most, "new")),
    el("p", { class: "note" }, files.length > 1 ? t("{0} partes. Guárdalas en la misma carpeta y abre la primera.", files.length) : files[0].name),
    el("div", { class: "acts-row" },
      el("button", { type: "button", class: "quiet", onclick: () => void save(files) }, t("Descargar otra vez")),
      el("button", { type: "button", class: "quiet", onclick: () => void carry(files, TASKS.find(({ id }) => id === "drop-files")!, true).catch(console.error) }, t("Pasarlo a otro equipo")),
    ),
    (less < 10 && lighter()) || "",
  );
}
function draw() {
  drawList();
  drawSum();
  $("#count").textContent = items.length ? String(items.length) : "";
  $<HTMLButtonElement>("#empty").disabled = !items.length;
  go.disabled = !items.length;
  drawOptions();
}
function drawOptions() {
  $("#format-note").textContent = format === "zip" ? t("Se abre en cualquier equipo sin instalar nada.") : t("Suele pesar menos que un ZIP. Para abrirlo hace falta Holi, 7-Zip, WinRAR o un sistema reciente.");
  const locked = !!word.value;
  $("#hide-row").hidden = !locked || format !== "7z";
  $("#word-note").hidden = !locked;
  const fits = wordFits(format, word.value);
  word.setAttribute("aria-invalid", String(!fits));
  $("#word-note").classList.toggle("bad", !fits);
  $("#word-note").textContent = !fits ? t("En un ZIP la contraseña no puede llevar acentos, ñ ni emojis. Cámbiala o usa 7z.") : `${t("Cifrado AES-256. Si pierdes la contraseña, nadie puede recuperarla.")}${format === "zip" ? ` ${t("En un ZIP los nombres de los archivos sí se ven, y Windows puede pedir 7-Zip o WinRAR para abrirlo.")}` : ""}`;
  $("#own-row").hidden = part.value !== "own";
  $("#part-note").hidden = part.value === "0";
  $("span", go).textContent = t("Comprimir en {0}", format === "zip" ? "ZIP" : "7z");
}

/* ---------- making it ---------- */
async function save(files: File[]) {
  for (const file of files) {
    await saveFile(file.name, file);
    // Browsers drop downloads that start at the same instant.
    if (files.length > 1) await new Promise((resolve) => setTimeout(resolve, 400));
  }
}
async function make() {
  const total = weigh(items);
  const recipe: Recipe = { format, level, password: word.value, hide, part: partSize() };
  if (recipe.part && total / recipe.part > 200) return toast(t("Saldrían demasiadas partes. Elige un tamaño más grande."));
  if (!wordFits(format, word.value)) return word.focus();
  const title = `${safeName(name.value.replace(new RegExp(`\\.${format}$`, "i"), "")) || t("archivos")}.${format}`;
  const list = items;
  try {
    const { whole, files: made } = await busy(t("Comprimiendo…"), (tell) =>
      zipper.ask({ do: "pack", files: list, name: title, recipe }, (read) => tell(read, total)));
    if (list !== items) return;
    const files = made.map((one) => cut(whole, one, one.path));
    done = { files, from: total };
    drawSum();
    await save(files);
  } catch (error) {
    if (stopped(error)) return;
    console.error(error);
    toast(why(error));
  }
}
go.addEventListener("click", () => void make());

/* ---------- options ---------- */
const reset = () => {
  if (done) {
    done = null;
    drawSum();
  }
  drawOptions();
};
bindSeg("format", (value) => { format = value as Format; reset(); });
bindSeg("level", (value) => { level = value as Level; reset(); });
bindToggle("hide", (on) => { hide = on; reset(); });
word.addEventListener("input", reset);
part.addEventListener("change", reset);
own.addEventListener("input", reset);
name.addEventListener("input", () => { named = !!name.value.trim(); });
const eye = $<HTMLButtonElement>("#show");
eye.addEventListener("click", () => {
  const on = word.type === "password";
  word.type = on ? "text" : "password";
  eye.setAttribute("aria-pressed", String(on));
  eye.textContent = on ? t("Ocultar") : t("Ver");
});
$("#empty").addEventListener("click", () => {
  const before = items;
  items = [];
  named = false;
  changed();
  toast(t("Lista vacía"), { name: t("Deshacer"), run: () => { items = [...before, ...items]; changed(); } });
});
if (!("webkitdirectory" in HTMLInputElement.prototype)) document.querySelectorAll<HTMLElement>("[data-folder]").forEach((label) => (label.hidden = true));
startWith((what) => {
  if (what === "lock") word.focus();
  if (what === "split") {
    part.value = "25";
    reset();
    part.focus();
  }
});
takeFiles(add, { folders: true, hidden: true });
draw();
