import { count, LANG, t } from "../../lib/i18n";
import type { Entry, Group, Report } from "../../lib/metadata/bytes";
import { bytes } from "../../lib/image/plan";
import { saveFile } from "../../lib/files";
import { ZIP_LIMIT, zipBlobs } from "../../lib/video/zip";
import { takeFiles } from "../files";
import { pathOf } from "../folders";
import { $, bindToggle, el, line, toast, work } from "../ui";

interface Item {
  id: string;
  file: File;
  report?: Report & { left: Entry[] };
  picture?: string;
}
let items: Item[] = [];
let picked = "";
let renamed = false;

const GROUPS: Record<Group, { name: string; icon: string }> = {
  place: { name: t("Lugar"), icon: "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" },
  person: { name: t("Personas"), icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0" },
  date: { name: t("Fechas"), icon: "M5 6h14v14H5zM5 10h14M9 3v4M15 3v4" },
  device: { name: t("Equipo y programas"), icon: "M7 3h10v18H7zM11 18h2" },
  other: { name: t("Otros datos"), icon: "M5 6h14M5 12h14M5 18h9" },
};
const ORDER: Group[] = ["place", "person", "date", "device", "other"];
const has = (item: Item, group: Group) => !!item.report?.entries.some((entry) => entry.group === group);

function headline(item: Item): string {
  const { report } = item;
  if (!report) return t("Revisando…");
  if (!report.kind || (!report.entries.length && !report.clean)) return t("No pudimos revisarlo");
  if (!report.entries.length) return t("No encontramos datos ocultos");
  const place = has(item, "place");
  const person = has(item, "person");
  if (place && person) return t("Dice dónde se hizo y quién lo hizo");
  if (place) return t("Dice dónde se hizo");
  if (person) return t("Dice quién lo hizo");
  if (has(item, "date")) return t("Dice cuándo se hizo");
  if (has(item, "device")) return t("Dice con qué se hizo");
  return t("Guarda algunos datos extra");
}
function short(item: Item): [string, string] {
  const { report } = item;
  if (!report) return [t("Revisando…"), ""];
  if (!report.kind || (!report.entries.length && !report.clean)) return [t("No se pudo revisar"), ""];
  const found = report.entries.length;
  if (!found) return [t("Sin datos ocultos"), "ok"];
  const words = count(found, "{0} dato", "{0} datos");
  return has(item, "place") ? [t("{0}, con ubicación", words), "hot"] : [words, ""];
}

/* ---------- reading, one file after another ---------- */
let worker: Worker | null = null;
let busy = "";
function next() {
  const item = items.find((one) => !one.report);
  if (busy || !item) return;
  busy = item.id;
  if (!worker) {
    // The worker takes its language from its name, which the bundler wants written out.
    worker = LANG === "en"
      ? new Worker(new URL("../../lib/metadata/inspect.worker.ts", import.meta.url), { type: "module", name: "en" })
      : new Worker(new URL("../../lib/metadata/inspect.worker.ts", import.meta.url), { type: "module", name: "es" });
    worker.onmessage = ({ data }: MessageEvent<{ id: string; report: Report & { left: Entry[] } }>) => done(data.id, data.report);
    worker.onerror = (event) => {
      console.error(event.message);
      worker?.terminate();
      worker = null;
      done(busy, { kind: "", entries: [], clean: null, left: [], note: t("Este archivo es demasiado grande para la memoria del navegador.") });
    };
  }
  worker.postMessage({ id: item.id, file: item.file });
}
function done(id: string, report: Report & { left: Entry[] }) {
  busy = "";
  const item = items.find((one) => one.id === id);
  if (item) item.report = report;
  draw();
  next();
}
function add(files: File[]) {
  const made = files.map((file): Item => ({ id: crypto.randomUUID(), file, picture: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined }));
  items = [...items, ...made];
  picked = made[0].id;
  draw();
  next();
}

/* ---------- drawing ---------- */
const OK = "M7 12.5l3.3 3.3L17 9";
const NO = "M12 7v6M12 16.5v.5";
const extension = (name: string) => /\.([^.]{1,5})$/.exec(name)?.[1] ?? "";
function picture(item: Item): HTMLElement {
  const blank = () => el("span", { class: "blank" }, extension(item.file.name).toUpperCase().slice(0, 4));
  if (!item.picture) return blank();
  const image = el("img", { loading: "lazy", src: item.picture, alt: "" });
  image.addEventListener("error", () => {
    item.picture = undefined;
    image.replaceWith(blank());
  });
  return image;
}
function rowOf(item: Item): HTMLElement {
  const [words, tone] = short(item);
  const remove = el("button", { type: "button", class: "x", "aria-label": t("Quitar {0}", item.file.name), onclick: () => {
    const at = items.indexOf(item);
    items = items.filter((one) => one !== item);
    if (picked === item.id) picked = items[Math.min(at, items.length - 1)]?.id ?? "";
    draw();
  } });
  remove.append(line("M6 6l12 12M18 6L6 18", 18));
  return el(
    "div",
    { class: `ph${item.id === picked ? " on" : ""}` },
    el("button", { type: "button", "aria-current": String(item.id === picked), onclick: () => { picked = item.id; draw(); } },
      picture(item), el("span", {}, el("b", { title: pathOf(item.file) }, item.file.name), el("small", { class: tone }, words))),
    remove,
  );
}
/* A folder may bring thousands of files: only the rows that changed are drawn again. */
const rows = new Map<string, { sign: string; row: HTMLElement }>();
function drawList() {
  const now = items.map((item) => {
    const sign = `${!!item.report} ${item.id === picked}`;
    const kept = rows.get(item.id);
    if (kept?.sign === sign) return kept.row;
    const row = rowOf(item);
    kept?.row.replaceWith(row);
    rows.set(item.id, { sign, row });
    return row;
  });
  const list = $("#list");
  if (now.length === list.children.length && now.every((row, at) => row === list.children[at])) return;
  const known = new Set(items.map((item) => item.id));
  for (const id of rows.keys()) if (!known.has(id)) rows.delete(id);
  list.replaceChildren(...now);
}

let shown = "";
function drawReport(item: Item | undefined) {
  const box = $("#report");
  $("#start").hidden = !!item;
  box.hidden = !item;
  const sign = item ? `${item.id} ${!!item.report}` : "";
  // Redrawing the same report would replay its entrance.
  if (sign === shown) return;
  shown = sign;
  if (!item) return;
  const { report } = item;
  const image = item.picture && el("img", { src: item.picture, alt: "" });
  if (image) image.addEventListener("error", () => image.remove());
  const facts = ORDER.flatMap((group) => {
    const entries = report?.entries.filter((entry) => entry.group === group) ?? [];
    if (!entries.length) return [];
    const icon = el("span", {});
    icon.append(line(GROUPS[group].icon, 22));
    const at = entries.find((entry) => entry.at)?.at;
    return [
      el(
        "section",
        { class: `fact ${group}` },
        el("h2", {}, icon, GROUPS[group].name),
        el("dl", {}, ...entries.map((entry) => el("div", {}, el("dt", {}, entry.name), el("dd", {}, entry.value)))),
        at && el("div", { class: "map" }, el("a", {
          class: "quiet", target: "_blank", rel: "noopener noreferrer",
          href: `https://www.openstreetmap.org/?mlat=${at[0]}&mlon=${at[1]}#map=16/${at[0]}/${at[1]}`,
        }, t("Ver en OpenStreetMap"))),
      ),
    ];
  });
  box.replaceChildren(
    el("header", {}, image, el("div", {}, el("h1", {}, headline(item)), el("p", {}, [pathOf(item.file), report?.kind, bytes(item.file.size)].filter(Boolean).join(" · ")))),
    ...(facts.length ? [el("div", { class: "facts" }, ...facts)] : []),
    ...(report?.note ? [el("p", { class: "note" }, report.note)] : []),
  );
  box.scrollTop = 0;
}

const cleanable = () => items.filter((item) => item.report?.clean && !item.report.left.length);
function drawChecks(item: Item | undefined) {
  const row = (state: string, words: string) => el("div", { class: "check", "data-state": state }, line((state === "ok" ? OK : NO), 22), el("span", {}, words));
  const rows: HTMLElement[] = [];
  const report = item?.report;
  if (item && !report) rows.push(row("wait", t("Leyendo el archivo…")));
  else if (report?.clean) {
    const found = report.entries.length;
    rows.push(row("ok", found ? count(found, "Quitamos {0} dato", "Quitamos {0} datos") : t("No había nada que quitar")));
    rows.push(report.left.length ? row("bad", t("Quedan {0} datos que no pudimos quitar", report.left.length)) : row("ok", t("Volvimos a leer la copia y ya no los tiene")));
    rows.push(row("ok", t("Misma calidad: no se vuelve a comprimir")));
    if (report.note) rows.push(row("bad", report.note));
  } else if (report) rows.push(row("bad", report.note ?? t("No podemos hacer una copia limpia de este archivo")));
  $("#checks").replaceChildren(...rows);
}
function draw() {
  const item = items.find((one) => one.id === picked);
  drawList();
  drawReport(item);
  drawChecks(item);
  const ready = cleanable();
  const waiting = items.some((one) => !one.report);
  const read = items.filter((one) => one.report).length;
  $("#count").textContent = !items.length ? "" : waiting && items.length > 1 ? `${read} / ${items.length}` : String(items.length);
  $<HTMLButtonElement>("#empty").disabled = !items.length;
  $<HTMLButtonElement>("#csv").disabled = waiting || !items.some((one) => one.report?.entries.length);
  const one = $<HTMLButtonElement>("#one");
  one.hidden = items.length < 2;
  one.disabled = !item || !ready.includes(item);
  const out = waiting ? 0 : items.length - ready.length;
  $("#left-out").hidden = !out || !ready.length;
  $("#left-out").textContent = count(out, "{0} archivo no va en la descarga porque no pudimos limpiarlo.", "{0} archivos no van en la descarga porque no pudimos limpiarlos.");
  const button = $<HTMLButtonElement>("#export");
  // Also while it says "Listo": files added in that moment are not read yet.
  button.disabled = waiting || !ready.length;
  if (button.dataset.state) return;
  $("span", button).textContent = ready.length > 1 ? t("Descargar {0} copias", ready.length) : t("Descargar copia limpia");
}

/* ---------- saving ---------- */
function named(list: Item[], whole = true): { name: string; blob: Blob }[] {
  const used = new Set<string>();
  return list.map((item, at) => {
    const end = extension(item.file.name);
    const plain = item.file.name.replace(/\.[^.]{1,5}$/, "");
    // A folder keeps its shape and its names; only the folder itself says it is the clean one.
    const [top, ...inner] = whole ? pathOf(item.file).split("/").slice(0, -1) : [];
    const folder = top ? `${[t("{0}-limpio", top), ...inner].join("/")}/` : "";
    const base = folder + (renamed ? t("archivo-{0}", at + 1) : folder ? plain : t("{0}-limpio", plain));
    let name = end ? `${base}.${end}` : base;
    for (let copy = 2; used.has(name.toLowerCase()); copy++) name = end ? `${base}-${copy}.${end}` : `${base}-${copy}`;
    used.add(name.toLowerCase());
    return { name, blob: item.report!.clean! };
  });
}
/** One copy as it is, or a ZIP. What does not fit in one ZIP goes in several. */
async function saveCopies(list: Item[]): Promise<void> {
  if (list.length === 1) {
    const [{ name, blob }] = named(list, false);
    return saveFile(name, blob);
  }
  const packs: { name: string; blob: Blob }[][] = [];
  let size = Infinity;
  for (const file of named(list)) {
    if (size + file.blob.size > ZIP_LIMIT || packs[packs.length - 1].length >= 60_000) {
      packs.push([]);
      size = 0;
    }
    packs[packs.length - 1].push(file);
    size += file.blob.size + 500;
  }
  for (const [at, pack] of packs.entries()) {
    await saveFile(`${t("copias-limpias")}${packs.length > 1 ? `-${at + 1}` : ""}.zip`, await zipBlobs(pack));
  }
}
const cell = (value: string) => {
  // A leading = or + would run as a formula when a spreadsheet opens the report.
  const safe = /^[=+@\t\r]|^-(?![\d.]+(,|$))/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
};
const button = $<HTMLButtonElement>("#export");
button.addEventListener("click", () => void work(button, t("Listo"), () => saveCopies(cleanable())));
button.addEventListener("settled", draw);
$("#one").addEventListener("click", async () => {
  const item = cleanable().find((one) => one.id === picked);
  if (!item) return;
  try {
    await saveCopies([item]);
  } catch (error) {
    console.error(error);
    toast(t("No se pudo descargar la copia."));
  }
});
$("#csv").addEventListener("click", async () => {
  const rows = items.flatMap((item) => (item.report?.entries ?? []).map((entry) => [pathOf(item.file), GROUPS[entry.group].name, entry.name, entry.value]));
  const text = [[t("Archivo"), t("Tipo"), t("Dato"), t("Valor")], ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
  try {
    // The mark at the start makes Excel read the accents.
    await saveFile(`${t("informe-metadatos")}.csv`, new Blob(["\uFEFF", text], { type: "text/csv" }));
  } catch (error) {
    console.error(error);
    toast(t("No se pudo descargar el informe."));
  }
});
$("#empty").addEventListener("click", () => {
  const before = items;
  items = [];
  picked = "";
  draw();
  toast(t("Lista vacía"), { name: t("Deshacer"), run: () => { items = before; picked = before[0].id; draw(); next(); } });
});
bindToggle("rename", (on) => { renamed = on; });
if (!("webkitdirectory" in HTMLInputElement.prototype)) document.querySelectorAll<HTMLElement>("[data-folder]").forEach((label) => (label.hidden = true));
takeFiles(add, { folders: true });
draw();
