import { fileName, saveFile } from "../../lib/files";
import { count, HERE, LOCALE, t } from "../../lib/i18n";
import { Helper } from "../../lib/scan/ask";
import { LOOKS, type Look } from "../../lib/scan/clean";
import { FULL, moveCorner, moveSide, turnQuad, type Paper, type Point, type Quad, type Size } from "../../lib/scan/geometry";
import { buildPdf, type Leaf } from "../../lib/scan/pdf";
import { PAIR, readPage, TONGUES, type Reading, type Tongue } from "../../lib/scan/read";
import type { Opened, Sheet } from "../../lib/scan/scan.worker";
import { saveAll, takeFiles } from "../files";
import { $, bindSeg, bindToggle, el, History, line, store, toast, work } from "../ui";
import { openCamera } from "./camera";

interface Edit {
  /** Absent until a person moves something: the detected sheet is used. */
  quad?: Quad;
  look: Look;
  force: number;
}
interface Item {
  file: File;
  opened?: Opened;
  /** Only a few pages keep their picture: twenty at once would fill a phone's memory. */
  view?: { sign: string; bitmap?: ImageBitmap };
  thumb: HTMLCanvasElement;
  failed?: { sign: string; open: boolean };
  reading?: { sign: string; value: Reading };
}
interface Settings {
  look: Look;
  force: number;
  paper: Paper;
  tongue: Tongue;
  format: "pdf" | "jpg";
  weight: "light" | "normal" | "most";
  search: boolean;
}
interface State {
  order: string[];
  edits: Record<string, Edit>;
  settings: Settings;
}

const KEY = "holi.scan";
/** Phones close pages that use too much memory. */
const CAP = matchMedia("(pointer: coarse)").matches ? 3200 : 4200;
const WEIGHTS = { light: { dpi: 130, quality: 60 }, normal: { dpi: 200, quality: 76 }, most: { dpi: 300, quality: 88 } };
/** Long side of a sheet in inches, to turn dots per inch into pixels. */
const LONG = 11.7;

const helper = new Helper();
const items = new Map<string, Item>();
let state: State = { order: [], edits: {}, settings: readSettings(store.read(KEY)) };
let picked = "";
let cornering = false;
let zoom = "fit";
/** Counts changes; the work is safe when the last download already had all of them. */
let changes = 0;
let kept = 0;

/** What each language of the reader downloads, in MB, next to the 2 of the reader itself. */
const WEIGHTS: Record<string, number> = { spa: 2.1, eng: 3, por: 1.4, fra: 0.7, deu: 1.3, ita: 1.7 };
function readSettings(from: unknown): Settings {
  const old = (from && typeof from === "object" ? from : {}) as Partial<Settings>;
  const one = <T extends string>(value: unknown, all: readonly T[], other: T) => (all.includes(value as T) ? (value as T) : other);
  return {
    look: one(old.look, LOOKS, "color"),
    force: typeof old.force === "number" && old.force >= 0 && old.force <= 100 ? old.force : 50,
    paper: one(old.paper, ["auto", "letter", "legal", "a4"], "auto"),
    tongue: one(old.tongue, TONGUES, HERE.reader),
    format: one(old.format, ["pdf", "jpg"], "pdf"),
    weight: one(old.weight, ["light", "normal", "most"], "normal"),
    search: old.search === true,
  };
}

const history = new History(state, (value) => {
  // Pages removed long ago are gone for good, see `release`.
  state = { ...value, order: value.order.filter((id) => items.has(id)) };
  changes++;
  if (!state.order.includes(picked)) pick(state.order[0] ?? "", false);
  update();
});
function put(change: Partial<State>, key = "") {
  state = { ...state, ...change };
  history.put(state, key);
  changes++;
  update();
}
const set = (change: Partial<Settings>, key = "") => put({ settings: { ...state.settings, ...change } }, key);
const setEdit = (id: string, change: Partial<Edit>, key = "") => put({ edits: { ...state.edits, [id]: { ...state.edits[id], ...change } } }, key);

const quadOf = (id: string): Quad => state.edits[id].quad ?? items.get(id)?.opened?.quad ?? FULL;
const sheetOf = (id: string): Sheet => {
  const { look, force } = state.edits[id];
  return { file: items.get(id)!.file, quad: quadOf(id), look, force, paper: state.settings.paper };
};
const signOf = (id: string) => {
  const { look, force } = state.edits[id];
  return JSON.stringify([quadOf(id), look, look === "photo" ? 0 : force, state.settings.paper]);
};

/* ---------- work in the background ---------- */
let busy = false;
let exporting = false;
let looksSign = "";
const looksOf = (id: string) => JSON.stringify([id, quadOf(id), state.edits[id].force, state.settings.paper]);

type Task = () => Promise<void>;
function next(): Task | null {
  const ids = [picked, ...state.order].filter((id) => id && items.has(id) && state.order.includes(id));
  for (const id of ids) {
    const item = items.get(id)!;
    if (item.failed?.open) continue;
    if (!item.opened) return () => open(id, item);
  }
  for (const id of ids) {
    const item = items.get(id)!;
    if (!item.opened) continue;
    const sign = signOf(id);
    if ((item.view?.sign !== sign || (id === picked && !item.view.bitmap)) && item.failed?.sign !== sign && !(cornering && id === picked)) return () => render(id, item, sign);
    if (id === picked && !cornering && looksSign !== looksOf(id) && !item.failed) return () => renderLooks(id);
  }
  return null;
}
async function pump() {
  if (busy || exporting) return;
  busy = true;
  for (let task = next(); task && !exporting; task = next()) {
    await task();
    release();
    draw();
  }
  busy = false;
}
/**
 * Removed pages wait without their picture in case someone undoes it. Only the
 * latest ones: the photos themselves also take memory.
 */
const WAITING = 15;
function release() {
  const gone = [...items.keys()].filter((id) => !state.order.includes(id));
  for (const id of gone) {
    const item = items.get(id)!;
    item.view?.bitmap?.close();
    item.view = undefined;
  }
  if (exporting) return;
  for (const id of gone.slice(0, -WAITING)) {
    items.delete(id);
    rows.delete(id);
  }
}
async function open(id: string, item: Item) {
  try {
    item.opened = await helper.ask<"open">({ kind: "open", file: item.file, cap: CAP });
  } catch {
    item.failed = { sign: "", open: true };
  }
}
let recent: string[] = [];
async function render(id: string, item: Item, sign: string) {
  try {
    const made = await helper.ask<"make">({ kind: "make", sheet: sheetOf(id), cap: CAP, as: "view", most: 1700, quality: 0 });
    item.view?.bitmap?.close();
    item.view = { sign, bitmap: made.view! };
    item.failed = undefined;
    thumbnail(item.thumb, made.view!, 96);
    recent = [id, ...recent.filter((other) => other !== id)];
    for (const old of recent.slice(4)) {
      const view = items.get(old)?.view;
      if (old === picked || !view) continue;
      view.bitmap?.close();
      view.bitmap = undefined;
    }
    recent = recent.filter((other) => items.get(other)?.view?.bitmap);
  } catch {
    item.failed = { sign, open: false };
  }
}
/** Without a page there is nothing to show; the last document must not stay on screen. */
function clearLooks() {
  if (!looksSign) return;
  looksSign = "";
  for (const look of LOOKS) {
    const canvas = $<HTMLCanvasElement>("canvas", looks[look]);
    canvas.width = canvas.height = 1;
  }
}
async function renderLooks(id: string) {
  const sign = looksOf(id);
  looksSign = sign;
  try {
    const made = await helper.ask<"looks">({ kind: "looks", sheet: sheetOf(id), cap: CAP });
    for (const look of LOOKS) {
      // The list may have been emptied meanwhile.
      if (looksSign === sign) paint($<HTMLCanvasElement>("canvas", looks[look]), made[look]);
      made[look].close();
    }
  } catch (error) {
    console.error(error);
  }
}

function paint(canvas: HTMLCanvasElement, bitmap: ImageBitmap) {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
}
function thumbnail(canvas: HTMLCanvasElement, bitmap: ImageBitmap, most: number) {
  const scale = most / Math.max(bitmap.width, bitmap.height);
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const pen = canvas.getContext("2d");
  if (!pen) return;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
}

/** A slider moves many times a second: start work once it rests. */
let resting = 0;
function update() {
  store.write(KEY, state.settings);
  release();
  draw();
  clearTimeout(resting);
  resting = window.setTimeout(() => void pump(), 120);
}

/* ---------- pages ---------- */
function add(files: File[]) {
  const photos = files.filter((file) => file.type.startsWith("image/") || /\.(hei[cf]|jpe?g|png|webp|avif)$/i.test(file.name));
  if (!photos.length) return toast(t("Este navegador no puede abrir esta foto. Prueba con JPG o PNG."));
  const edits = { ...state.edits };
  const ids = photos.map((file) => {
    const id = crypto.randomUUID();
    items.set(id, { file, thumb: el("canvas", { width: 1, height: 1 }) });
    edits[id] = { look: state.settings.look, force: state.settings.force };
    return id;
  });
  pick(ids[0], false);
  put({ order: [...state.order, ...ids], edits });
}
function pick(id: string, show = true) {
  picked = id;
  cornering = false;
  if (show) update();
}
function remove(id: string) {
  const { order } = state;
  const at = order.indexOf(id);
  const rest = order.filter((item) => item !== id);
  if (picked === id) pick(rest[Math.min(at, rest.length - 1)] ?? "", false);
  put({ order: rest });
  toast(t("Hoja quitada"), { name: t("Deshacer"), run: () => restore([id], at) });
}
/** Bring removed pages back without touching what was added since. */
function restore(ids: string[], at: number) {
  const back = ids.filter((id) => items.has(id) && !state.order.includes(id));
  if (!back.length) return;
  const order = [...state.order];
  order.splice(at, 0, ...back);
  pick(back[0], false);
  put({ order });
}
function shift(id: string, to: number) {
  const order = state.order.filter((item) => item !== id);
  order.splice(Math.max(0, Math.min(order.length, to)), 0, id);
  if (order.join() !== state.order.join()) put({ order });
}

const list = $("#list");
const rows = new Map<string, HTMLElement>();
let dragged = "";
function rowOf(id: string): HTMLElement {
  let row = rows.get(id);
  if (!row) {
    row = el(
      "div",
      {
        class: "ph",
        draggable: true,
        ondragstart: (event: DragEvent) => {
          dragged = id;
          event.dataTransfer?.setData("text/plain", "");
          row!.classList.add("drag");
        },
        ondragend: () => {
          dragged = "";
          list.querySelectorAll(".aim, .drag").forEach((item) => item.classList.remove("aim", "below", "drag"));
        },
        ondragover: () => {
          list.querySelectorAll(".aim").forEach((item) => item.classList.remove("aim", "below"));
          if (!dragged || dragged === id) return;
          row!.classList.add("aim");
          row!.classList.toggle("below", state.order.indexOf(dragged) < state.order.indexOf(id));
        },
        ondrop: () => {
          if (!dragged || dragged === id) return;
          // It takes this row's place: going down it lands after the row, going up before it.
          shift(dragged, state.order.indexOf(id));
        },
      },
      el("button", { type: "button", onclick: () => pick(id) }, items.get(id)!.thumb, el("span", {}, el("b"), el("small"))),
      el("button", { type: "button", class: "x", onclick: () => remove(id) }, line("M6 6l12 12M18 6 6 18", 18)),
    );
    rows.set(id, row);
  }
  return row;
}
let seen = "";
function drawList() {
  const wanted = state.order.map(rowOf);
  if (wanted.length !== list.children.length || wanted.some((row, at) => list.children[at] !== row)) list.replaceChildren(...wanted);
  state.order.forEach((id, at) => {
    const item = items.get(id)!;
    const row = rowOf(id);
    const { opened, failed, view } = item;
    row.classList.toggle("on", id === picked);
    $("button", row).setAttribute("aria-current", String(id === picked));
    $("b", row).textContent = t("Hoja {0}", at + 1);
    $(".x", row).setAttribute("aria-label", t("Quitar la hoja {0}", at + 1));
    $("small", row).textContent = failed?.open
      ? t("No se pudo abrir")
      : !opened || !view
        ? t("Abriendo…")
        : !opened.found && !state.edits[id].quad
          ? t("Revisa las esquinas")
          : item.file.name;
  });
  if (picked && seen !== picked) {
    // Only the list moves, never the page.
    const row = rowOf(picked);
    list.scrollTo({ left: row.offsetLeft - list.offsetLeft - 8, top: row.offsetTop - list.offsetTop - list.clientHeight / 2 });
  }
  seen = picked;
  $("#count").textContent = state.order.length ? String(state.order.length) : "";
  $<HTMLButtonElement>("#empty").disabled = !state.order.length;
}

/* ---------- preview ---------- */
const view = $("#view");
const sheet = $<HTMLCanvasElement>("#sheet");
const corners = $("#corners");
const wait = $("#wait");
let shown: ImageBitmap | null = null;
let shownId = "";
let shownPhoto: Opened["small"] | null = null;
const photo = $<HTMLImageElement>("#photo");

function box(node: HTMLElement, size: Size) {
  node.style.setProperty("--r", String(size.width / size.height));
  node.style.setProperty("--w", String(size.width));
  node.style.setProperty("--dpr", String(devicePixelRatio || 1));
}
function say(text: string) {
  wait.hidden = !text;
  if (wait.textContent !== text) wait.textContent = text;
}
function drawStage() {
  const item = items.get(picked);
  const on = !!item && state.order.includes(picked);
  $("#start").hidden = on;
  $("#dock").hidden = !on;
  view.classList.toggle("full", on && !cornering && zoom === "full");
  $("#dock-page").hidden = cornering;
  $("#dock-corners").hidden = !cornering;
  $("#cropper").setAttribute("aria-pressed", String(cornering));
  $("#cropper span").textContent = cornering ? t("Listo") : t("Esquinas");
  $<HTMLButtonElement>("#cropper").disabled = !item?.opened;
  $<HTMLButtonElement>("#turn").disabled = !item?.opened;
  const at = state.order.indexOf(picked);
  $<HTMLButtonElement>("#earlier").disabled = at <= 0;
  $<HTMLButtonElement>("#later").disabled = at < 0 || at === state.order.length - 1;
  corners.hidden = !on || !cornering || !item?.opened;
  sheet.hidden = !on || cornering || !item?.view?.bitmap;
  if (!on || !item) return say("");
  if (item.failed?.open) return say(t("Este navegador no puede abrir esta foto. Prueba con JPG o PNG."));
  if (!item.opened) return say(t("Abriendo…"));
  if (cornering) {
    say(t("Arrastra las esquinas hasta la orilla de la hoja."));
    return drawCorners(item.opened);
  }
  const fresh = item.view?.sign === signOf(picked);
  sheet.classList.toggle("busy", !fresh);
  const ready = !!item.view?.bitmap;
  if (item.view?.bitmap && shown !== item.view.bitmap) {
    shown = item.view.bitmap;
    box(sheet, shown);
    paint(sheet, shown);
    if (shownId !== picked) {
      sheet.classList.remove("new");
      void sheet.offsetWidth;
      sheet.classList.add("new");
    }
    shownId = picked;
  }
  if (item.failed) say(t("No alcanzó la memoria para esta hoja. Cierra otras pestañas e intenta de nuevo."));
  else if (!fresh || !ready) say(t("Limpiando la hoja…"));
  else say(!item.opened.found && !state.edits[picked].quad ? t("No encontramos la orilla de la hoja. Usa «Esquinas» para marcarla.") : "");
}

let live: Quad | null = null;
function drawCorners(opened: Opened) {
  if (shownPhoto !== opened.small) {
    shownPhoto = opened.small;
    URL.revokeObjectURL(photo.src);
    photo.src = URL.createObjectURL(opened.small.blob);
    box(corners, opened.small);
  }
  const quad = live ?? quadOf(picked);
  const path = quad.map(({ x, y }) => `${x},${y}`);
  $("#outline polygon").setAttribute("points", path.join(" "));
  $("#outline .dim").setAttribute("d", `M0 0H1V1H0Z M${path.join("L")}Z`);
  const place = (node: HTMLElement, { x, y }: Point) => {
    node.style.left = `${x * 100}%`;
    node.style.top = `${y * 100}%`;
  };
  corners.querySelectorAll<HTMLElement>(".corner").forEach((node, at) => place(node, quad[at]));
  corners.querySelectorAll<HTMLElement>(".side").forEach((node, at) => {
    const a = quad[at];
    const b = quad[(at + 1) % 4];
    place(node, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    node.style.setProperty("--turn", `${Math.atan2((b.y - a.y) * opened.small.height, (b.x - a.x) * opened.small.width)}rad`);
  });
}

/** A closer look at what is under the finger. */
const loupe = $<HTMLCanvasElement>("#loupe");
function look(at: Point | null) {
  loupe.hidden = !at;
  if (!at || !shownPhoto) return;
  const { width: wide, height: tall } = shownPhoto;
  const half = Math.max(wide, tall) / 22;
  const pen = loupe.getContext("2d");
  if (!pen) return;
  const { width } = loupe;
  pen.fillStyle = "#17151f";
  pen.fillRect(0, 0, width, width);
  pen.drawImage(photo, at.x * wide - half, at.y * tall - half, half * 2, half * 2, 0, 0, width, width);
  const quad = live ?? quadOf(picked);
  pen.strokeStyle = "#4be08a";
  pen.lineWidth = 4;
  pen.beginPath();
  quad.forEach((point, index) => {
    const x = ((point.x - at.x) * wide * width) / (half * 2) + width / 2;
    const y = ((point.y - at.y) * tall * width) / (half * 2) + width / 2;
    if (index) pen.lineTo(x, y);
    else pen.moveTo(x, y);
  });
  pen.closePath();
  pen.stroke();
  const box = corners.getBoundingClientRect();
  // Above the finger, or below when there is no room.
  const up = at.y * box.height > 130 ? -104 : 104;
  loupe.style.left = `${Math.max(50, Math.min(box.width - 50, at.x * box.width))}px`;
  loupe.style.top = `${at.y * box.height + up}px`;
}
corners.addEventListener("pointerdown", (event) => {
  const grip = (event.target as Element).closest<HTMLElement>("[data-corner], [data-side]");
  if (!grip || event.button) return;
  const id = picked;
  const start = quadOf(id);
  const corner = Number(grip.dataset.corner ?? -1);
  const side = Number(grip.dataset.side ?? -1);
  const { width, height } = corners.getBoundingClientRect();
  grip.setPointerCapture(event.pointerId);
  live = start;
  if (corner >= 0) look(start[corner]);
  const move = (to: PointerEvent) => {
    const by = { x: (to.clientX - event.clientX) / width, y: (to.clientY - event.clientY) / height };
    live = corner >= 0 ? moveCorner(live ?? start, corner, { x: start[corner].x + by.x, y: start[corner].y + by.y }) : moveSide(start, side, by);
    drawCorners(items.get(id)!.opened!);
    if (corner >= 0) look(live[corner]);
  };
  const end = () => {
    grip.removeEventListener("pointermove", move);
    grip.removeEventListener("pointerup", end);
    grip.removeEventListener("pointercancel", end);
    const quad = live;
    live = null;
    look(null);
    if (quad && quad !== start) setEdit(id, { quad });
  };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);
});
corners.addEventListener("keydown", (event) => {
  const grip = (event.target as Element).closest<HTMLElement>("[data-corner], [data-side]");
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!grip || !way) return;
  event.preventDefault();
  const step = event.shiftKey ? 0.02 : 0.003;
  const quad = quadOf(picked);
  const by = { x: way[0] * step, y: way[1] * step };
  const corner = Number(grip.dataset.corner ?? -1);
  const next = corner >= 0 ? moveCorner(quad, corner, { x: quad[corner].x + by.x, y: quad[corner].y + by.y }) : moveSide(quad, Number(grip.dataset.side), by);
  setEdit(picked, { quad: next }, `corner ${picked}`);
});

/* ---------- settings ---------- */
const NAMES: Record<Look, [name: string, note: string]> = {
  color: [t("Color"), t("Papel blanco y colores vivos. Sirve para casi todo.")],
  gray: [t("Grises"), t("Papel blanco sin color. Bueno para imprimir.")],
  ink: [t("Tinta"), t("Solo negro y blanco. El archivo más ligero.")],
  photo: [t("Foto"), t("Solo endereza, sin limpiar.")],
};
/** The look of the picked page is also what the next pages start with. */
function setLook(change: Partial<Pick<Edit, "look" | "force">>, key = "") {
  const settings = { ...state.settings, ...change };
  const edits = picked && state.edits[picked] ? { ...state.edits, [picked]: { ...state.edits[picked], ...change } } : state.edits;
  put({ settings, edits }, key);
}
const looks = Object.fromEntries(
  LOOKS.map((look) => [
    look,
    el("button", { type: "button", class: "tile", onclick: () => setLook({ look }) }, el("canvas", { width: 1, height: 1 }), NAMES[look][0]),
  ]),
) as Record<Look, HTMLButtonElement>;
$("#looks").append(...LOOKS.map((look) => looks[look]));

const segs = {
  paper: bindSeg("paper", (value) => set({ paper: value as Paper })),
  tongue: bindSeg("tongue", (value) => set({ tongue: value as Tongue })),
  format: bindSeg("format", (value) => set({ format: value as Settings["format"] })),
  weight: bindSeg("weight", (value) => set({ weight: value as Settings["weight"] })),
};
const setSearch = bindToggle("search", (search) => set({ search }));
bindSeg("zoom", (value) => {
  zoom = value;
  drawStage();
  if (value === "full") view.scrollTo((view.scrollWidth - view.clientWidth) / 2, 0);
});

const today = () => new Date().toLocaleDateString("sv-SE");
const nameBox = $<HTMLInputElement>("#name");
nameBox.placeholder = t("Escaneo {0}", today());
const title = () => nameBox.value.trim() || t("Escaneo {0}", today());

function drawPanel() {
  const { settings } = state;
  const now = (state.order.includes(picked) && state.edits[picked]) || settings;
  for (const look of LOOKS) looks[look].setAttribute("aria-pressed", String(look === now.look));
  $("#look-note").textContent = NAMES[now.look][1];
  $("#force-box").hidden = now.look === "photo";
  const force = $<HTMLInputElement>("#force");
  force.value = String(now.force);
  force.style.setProperty("--p", `${now.force}%`);
  $("#force-value").textContent = String(now.force);
  $("#look-all").hidden = state.order.length < 2 || state.order.every((id) => state.edits[id].look === now.look && state.edits[id].force === now.force);
  segs.paper.set(settings.paper);
  segs.tongue.set(settings.tongue);
  segs.format.set(settings.format);
  segs.weight.set(settings.weight);
  setSearch(settings.search);
  $("#search-row").hidden = settings.format !== "pdf";
  $("#read-note").textContent = t("La primera vez descarga el lector, unos {0} MB. Lee mejor lo impreso que lo escrito a mano.", Math.round(2 + (settings.tongue === "both" ? [PAIR, "eng"] : [settings.tongue]).reduce((all, one) => all + (WEIGHTS[one] ?? 2), 0)));
}

const button = $<HTMLButtonElement>("#export");
const readButton = $<HTMLButtonElement>("#read");
const good = () => state.order.filter((id) => items.get(id)?.opened);
const missing = () => state.order.filter((id) => items.get(id)?.failed?.open).length;
function drawFoot() {
  const total = good().length;
  const opening = state.order.some((id) => { const item = items.get(id)!; return !item.opened && !item.failed; });
  button.disabled = !total || opening || (exporting && !button.dataset.state);
  const bad = missing();
  $("#missing").hidden = !bad;
  $("#missing").textContent = bad ? count(bad, "{0} foto no se pudo abrir y no saldrá en el archivo.", "{0} fotos no se pudieron abrir y no saldrán en el archivo.") : "";
  readButton.disabled = !total || opening || exporting;
  if (!button.dataset.state && !exporting)
    $("span", button).textContent = state.settings.format === "pdf" ? t("Descargar PDF") : total > 1 ? t("Descargar {0} imágenes", total) : t("Descargar imagen");
}
function draw() {
  drawList();
  drawPanel();
  drawStage();
  drawFoot();
  if (!state.order.length) clearLooks();
}

/* ---------- reading and saving ---------- */
/** Hold the preview work while every page is made at full size. */
async function alone<T>(job: () => Promise<T>): Promise<T> {
  exporting = true;
  drawFoot();
  try {
    return await job();
  } finally {
    exporting = false;
    drawFoot();
    void pump();
  }
}
async function readingOf(item: Item, sheet: Sheet, tongue: Tongue, tell: (part: number) => void): Promise<Reading> {
  const sign = JSON.stringify([sheet.quad, tongue, sheet.paper]);
  if (item.reading?.sign === sign) return item.reading.value;
  // Always from a clean grey copy: it reads better than the photo or pure black and white.
  const made = await helper.ask<"make">({ kind: "make", sheet: { ...sheet, look: "gray", force: 50 }, cap: CAP, as: "jpg", most: 2500, quality: 88 });
  const value = await readPage(new Blob([made.bytes as BlobPart], { type: "image/jpeg" }), made.size, tongue, tell);
  item.reading = { sign, value };
  return value;
}

/** The pages as they are now: people can go on editing while a file is made. */
const snapshot = () => good().map((id) => ({ item: items.get(id)!, sheet: sheetOf(id), place: state.order.indexOf(id) + 1 }));

const textBox = $<HTMLTextAreaElement>("#text-box");
const textDialog = $<HTMLDialogElement>("#text");
readButton.addEventListener("click", async () => {
  const pages = snapshot();
  const { tongue } = state.settings;
  const name = readButton.textContent;
  try {
    const texts = await alone(async () => {
      readButton.textContent = t("Cargando el lector…");
      const all: string[] = [];
      for (const [at, { item, sheet, place }] of pages.entries()) {
        const { text } = await readingOf(item, sheet, tongue, () => (readButton.textContent = t("Leyendo {0} de {1}…", at + 1, pages.length)));
        if (text) all.push(pages.length > 1 ? `${t("Hoja {0}", place)}\n\n${text}` : text);
      }
      return all;
    });
    if (!texts.length) return toast(t("No encontramos texto en estas hojas."));
    textBox.value = texts.join("\n\n\n");
    textDialog.showModal();
    textBox.scrollTop = 0;
  } catch (error) {
    console.error(error);
    toast(t("El lector no cargó"));
  } finally {
    readButton.textContent = name;
  }
});
$("#text-close").addEventListener("click", () => textDialog.close());
$("#text-save").addEventListener("click", () => void saveFile(`${fileName(title())}.txt`, new Blob([textBox.value], { type: "text/plain;charset=utf-8" })));
const copyButton = $<HTMLButtonElement>("#text-copy");
copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(textBox.value);
    $("span", copyButton).textContent = t("Copiado");
    setTimeout(() => ($("span", copyButton).textContent = t("Copiar")), 1600);
  } catch {
    textBox.select();
  }
});

button.addEventListener("click", () =>
  void work(button, t("Listo"), () =>
    alone(async () => {
      const { format, weight, search, tongue } = state.settings;
      const inside = changes;
      const { dpi, quality } = WEIGHTS[weight];
      const pages = snapshot();
      const label = $("span", button);
      const leaves: Leaf[] = [];
      for (const [at, { item, sheet }] of pages.entries()) {
        if (pages.length > 1) label.textContent = t("Hoja {0} de {1}…", at + 1, pages.length);
        // One bit per pixel weighs little, and letters need the extra dots.
        const dots = sheet.look === "ink" && format === "pdf" ? Math.max(200, dpi * 1.5) : dpi;
        const words = search && format === "pdf" ? (await readingOf(item, sheet, tongue, () => {})).words : undefined;
        const made = await helper.ask<"make">({ kind: "make", sheet, cap: CAP, as: format, most: Math.round(LONG * Math.min(300, dots)), quality });
        leaves.push({ ...made, bytes: made.bytes!, words });
      }
      const name = fileName(title());
      if (format === "pdf") await saveFile(`${name}.pdf`, new Blob([(await buildPdf(leaves, title())) as BlobPart], { type: "application/pdf" }));
      else {
        const wide = String(leaves.length).length;
        await saveAll(
          leaves.map((leaf, at) => ({
            name: leaves.length > 1 ? `${name}-${String(at + 1).padStart(wide, "0")}.jpg` : `${name}.jpg`,
            blob: new Blob([leaf.bytes as BlobPart], { type: "image/jpeg" }),
          })),
          `${name}.zip`,
        );
      }
      kept = inside;
    }),
  ),
);
button.addEventListener("settled", drawFoot);

/* ---------- controls ---------- */
$("#force").addEventListener("input", (event) => setLook({ force: Number((event.target as HTMLInputElement).value) }, "force"));
$("#look-all").addEventListener("click", () => {
  const { look, force } = state.edits[picked];
  put({ edits: Object.fromEntries(Object.entries(state.edits).map(([id, edit]) => [id, { ...edit, look, force }])) });
  toast(t("Aplicado a {0} hojas", state.order.length));
});
$("#turn").addEventListener("click", () => setEdit(picked, { quad: turnQuad(quadOf(picked)) }));
$("#earlier").addEventListener("click", () => shift(picked, state.order.indexOf(picked) - 1));
$("#later").addEventListener("click", () => shift(picked, state.order.indexOf(picked) + 1));
$("#cropper").addEventListener("click", () => {
  cornering = !cornering;
  update();
  if (cornering) $(".corner").focus({ preventScroll: true });
});
$("#detect").addEventListener("click", () => setEdit(picked, { quad: undefined }));
$("#whole").addEventListener("click", () => setEdit(picked, { quad: FULL }));
$("#empty").addEventListener("click", () => {
  const { order } = state;
  pick("", false);
  put({ order: [] });
  toast(t("Lista vacía"), { name: t("Deshacer"), run: () => restore(order, 0) });
});
document.querySelectorAll("[data-camera]").forEach((item) => item.addEventListener("click", () => void openCamera((file) => add([file]))));
addEventListener("beforeunload", (event) => {
  if (state.order.length && changes !== kept) event.preventDefault();
});
takeFiles(add);
draw();
