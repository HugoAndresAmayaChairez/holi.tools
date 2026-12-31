import { count, LOCALE, t } from "../../lib/i18n";
import type { Done, Job, Reply } from "../../lib/image/image.worker";
import { askPhoto } from "../../lib/image/ask";
import { drawCovers, drawPhoto } from "../../lib/image/draw";
import { coverOf, hides } from "../../lib/image/faces";
import { NO_MARK, textArt, type Mark } from "../../lib/image/mark";
import { painted, type Mask } from "../../lib/image/matte";
import {
  bytes, centred, change, DEFAULTS, dragCrop, flip, formatOf, GOALS, goalOf, names, outputOf, RATIOS, seen, SOCIAL, turned, turnRight,
  unseen, UNTOUCHED, WHOLE, type CoverStyle, type Crop, type Edit, type Settings, type Size, type Subject,
} from "../../lib/image/plan";
import { findFaces, findSubject, whyOf } from "../../lib/image/vision";
import { $, bindSeg, bindToggle, el, History, line, store, toast, work } from "../ui";
import { saveAll, takeFiles } from "../files";
import { startWith } from "../start";

interface Photo {
  id: string;
  file: File;
  thumb: string;
  source?: Size;
  result?: Done & { sign: string; url: string };
  before?: { sign: string; bitmap: ImageBitmap };
  failed?: { sign: string; error: "open" | "write" };
  /** What to keep when the background goes away, once found. */
  mask?: { subject: Subject; mask: Mask };
}
interface State {
  settings: Settings;
  order: string[];
  edits: Record<string, Edit>;
  mark: Mark;
}
type Mode = "" | "crop" | "cover" | "back" | "mark";

const KEY = "holi.image";
const photos = new Map<string, Photo>();
let state: State = { settings: readSettings(store.read(KEY)), order: [], edits: {}, mark: readMark(store.read(`${KEY}.mark`)) };
let picked = "";
let mode: Mode = "";
/** Brush over the cut-out: bring back, remove, or just look. */
let brush: "" | "keep" | "drop" = "";

function readSettings(saved: unknown): Settings {
  const from = (saved && typeof saved === "object" ? saved : {}) as Partial<Settings>;
  const number = (value: unknown, low: number, high: number, other: number) =>
    typeof value === "number" && value >= low && value <= high ? Math.round(value) : other;
  return {
    format: ["same", "jpg", "webp", "avif", "png"].includes(from.format as string) ? from.format! : DEFAULTS.format,
    aim: from.aim === "weight" ? "weight" : "quality",
    quality: number(from.quality, 20, 100, DEFAULTS.quality),
    weight: number(from.weight, 5, 50_000, DEFAULTS.weight),
    width: number(from.width, 1, 16_000, 0),
    height: number(from.height, 1, 16_000, 0),
  };
}

/** The words and style stay for next time, but a new visit never starts with a mark on. */
function readMark(saved: unknown): Mark {
  const from = (saved && typeof saved === "object" ? saved : {}) as Partial<Mark>;
  const number = (value: unknown, low: number, high: number, other: number) =>
    typeof value === "number" && value >= low && value <= high ? value : other;
  return {
    kind: "none",
    text: typeof from.text === "string" ? from.text.slice(0, 120) : NO_MARK.text,
    tile: from.tile === true,
    place: number(from.place, 0, 8, NO_MARK.place),
    size: number(from.size, 4, 100, NO_MARK.size),
    strength: number(from.strength, 10, 100, NO_MARK.strength),
    color: /^#[0-9a-f]{6}$/i.test(from.color ?? "") ? from.color! : NO_MARK.color,
  };
}

const history = new History(state, (value) => {
  state = value;
  if (!state.order.includes(picked)) picked = state.order[0] ?? "";
  update();
});
function put(change: Partial<State>, key = "") {
  state = { ...state, ...change };
  history.put(state, key);
  update();
}
const set = (change: Partial<Settings>, key = "") => put({ settings: { ...state.settings, ...change } }, key);
const editOf = (id: string) => state.edits[id] ?? UNTOUCHED;
const setMark = (change: Partial<Mark>, key = "") => put({ mark: { ...state.mark, ...change } }, key);
const setEdit = (id: string, edit: Edit, key = "") => put({ edits: { ...state.edits, [id]: edit } }, key);

const shapeSign = (id: string) => {
  const { turn, mirror, crop, size } = editOf(id);
  return JSON.stringify([turn, mirror, crop, size, state.settings.width, state.settings.height, state.settings.format === "jpg"]);
};
const signOf = (id: string) => {
  const { format, aim, quality, weight } = state.settings;
  const { cut, covers, cover } = editOf(id);
  return JSON.stringify([shapeSign(id), format, aim, aim === "quality" ? quality : weight, cut, covers?.length ? [covers, cover] : 0, art?.sign]);
};

/* ---------- watermark ---------- */
let art: { sign: string; bitmap: ImageBitmap; mark: Mark } | null = null;
let logo: { id: string; name: string; bitmap: ImageBitmap } | null = null;
let artAsked = "";
/** Draw the mark once for every photo. Until it is ready, no photo counts as finished. */
const artSign = () => {
  const { mark } = state;
  const drawn = mark.kind === "text" && mark.text.trim() ? `text ${mark.text.trim()} ${mark.color}` : mark.kind === "logo" && logo ? `logo ${logo.id}` : "";
  return drawn && JSON.stringify([drawn, mark.tile, mark.tile ? 0 : mark.place, mark.size, mark.strength]);
};
const artLate = () => artSign() !== (art?.sign ?? "");
async function makeArt() {
  const { mark } = state;
  const sign = artSign();
  if (sign === (art?.sign ?? "")) {
    artAsked = sign;
    return;
  }
  if (sign === artAsked) return;
  artAsked = sign;
  let bitmap: ImageBitmap | null = null;
  try {
    if (sign) bitmap = mark.kind === "text" ? await textArt(mark.text, mark.color) : (logo?.bitmap ?? null);
  } catch (error) {
    console.error(error);
  }
  if (artAsked !== sign) return;
  if (sign && !bitmap) {
    artAsked = "";
    art = null;
    toast(t("No se pudo preparar la marca de agua."));
    return setMark({ kind: "none" });
  }
  const old = art?.bitmap;
  art = bitmap && { sign, bitmap, mark };
  if (old && old !== bitmap && old !== logo?.bitmap) old.close();
  update();
}

/* ---------- removing backgrounds ---------- */
let seeking = "";
let got = 0;
const maskOf = (id: string): Mask | undefined => {
  const { cut } = editOf(id);
  const found = photos.get(id)?.mask;
  return cut && found?.subject === cut.subject ? found.mask : undefined;
};
const lacksMask = (id: string) => !!editOf(id).cut && !maskOf(id);
async function seek() {
  if (seeking) return;
  const id = [picked, ...state.order].find((item) => item && state.order.includes(item) && lacksMask(item) && photos.get(item)?.failed?.error !== "open");
  if (!id) return;
  const photo = photos.get(id)!;
  const { subject } = editOf(id).cut!;
  seeking = id;
  got = 0;
  drawStage();
  try {
    photo.mask = { subject, mask: await findSubject(photo.file, subject, matchMedia("(pointer: coarse)").matches, (part) => {
      got = part;
      drawStage();
    }) };
  } catch (error) {
    const why = whyOf(error);
    if (why === "open") photo.failed = { sign: signOf(id), error: "open" };
    else {
      // Turn it off everywhere it is still pending, so one failure is not repeated for each photo.
      const edits = { ...state.edits };
      for (const item of state.order) if (lacksMask(item)) edits[item] = { ...editOf(item), cut: undefined };
      put({ edits });
      toast(why === "net" ? t("No se pudo descargar la herramienta de fondo. Revisa tu conexión e intenta de nuevo.") : t("No alcanzó la memoria para quitar el fondo de esta foto."));
    }
  }
  seeking = "";
  draw();
  pump();
  void seek();
}

/* ---------- work in the background ---------- */
const lanes: { worker: Worker; job: { id: string; sign: string; shape: string } | null }[] = [];
const most = Math.max(1, Math.min(matchMedia("(pointer: coarse)").matches ? 2 : 4, (navigator.hardwareConcurrency || 2) - 1));

function needs(id: string): boolean {
  const photo = photos.get(id);
  if (!photo) return false;
  const sign = signOf(id);
  if (photo.failed && (photo.failed.error === "open" || photo.failed.sign === sign)) return false;
  if (lanes.some((lane) => lane.job?.id === id) || lacksMask(id) || artLate()) return false;
  return photo.result?.sign !== sign || (id === picked && photo.before?.sign !== shapeSign(id));
}
function pump() {
  for (;;) {
    const id = [picked, ...state.order].find((item) => item && needs(item));
    if (!id) return;
    let lane = lanes.find((item) => !item.job);
    if (!lane) {
      if (lanes.length >= most) return;
      const worker = new Worker(new URL("../../lib/image/image.worker.ts", import.meta.url), { type: "module" });
      const made: (typeof lanes)[number] = { worker, job: null };
      worker.onmessage = ({ data }: MessageEvent<Reply>) => finish(made, data);
      worker.onerror = (event) => {
        console.error(event.message);
        lanes.splice(lanes.indexOf(made), 1);
        worker.terminate();
        if (made.job) finish(made, { id: made.job.id, error: "write" });
      };
      lanes.push(made);
      lane = made;
    }
    const photo = photos.get(id)!;
    const shape = shapeSign(id);
    lane.job = { id, sign: signOf(id), shape };
    const before = id === picked && photo.before?.sign !== shape;
    lane.worker.postMessage({
      id, file: photo.file, edit: editOf(id), settings: state.settings, before, mask: maskOf(id), mark: art ? { art: art.bitmap, mark: art.mark } : undefined,
    } satisfies Job);
  }
}
function finish(lane: (typeof lanes)[number], reply: Reply) {
  const job = lane.job!;
  lane.job = null;
  const photo = photos.get(reply.id);
  if (photo) {
    if ("error" in reply) photo.failed = { sign: job.sign, error: reply.error };
    else {
      if (photo.result) URL.revokeObjectURL(photo.result.url);
      photo.failed = undefined;
      photo.source = reply.source;
      photo.result = { ...reply, sign: job.sign, url: URL.createObjectURL(reply.blob) };
      if (reply.before) {
        photo.before?.bitmap.close();
        photo.before = { sign: job.shape, bitmap: reply.before };
      }
    }
  }
  draw();
  pump();
}

/** A slider moves many times a second: start work once it rests. */
let resting = 0;
function update() {
  store.write(KEY, state.settings);
  store.write(`${KEY}.mark`, state.mark);
  draw();
  clearTimeout(resting);
  resting = window.setTimeout(() => {
    pump();
    void seek();
    void makeArt();
  }, 140);
}

/* ---------- opening ---------- */
async function thumbnailOf(file: Blob): Promise<string> {
  const photo = await askPhoto(file);
  const scale = 96 / Math.min(photo.width, photo.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  canvas.getContext("2d")?.drawImage(photo, (96 - photo.width * scale) / 2, (96 - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
  photo.close();
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : ""), "image/png"));
}
/** Someone who came to remove a background gets it done, instead of a switch to find. */
let cutFirst = false;
const freshCut = (id: string): Edit => ({ ...editOf(id), cut: { subject: "auto", color: "", strokes: [] } });
async function add(files: Iterable<File>) {
  const all = [...files];
  const good = all.filter((file) => file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name));
  if (good.length < all.length) toast(good.length ? t("Dejamos fuera los archivos que no son fotos") : t("Elige archivos de imagen"));
  if (!good.length) return;
  const made = good.map((file): Photo => ({ id: crypto.randomUUID(), file, thumb: "" }));
  for (const photo of made) photos.set(photo.id, photo);
  picked = made[0].id;
  const edits = cutFirst ? { ...state.edits, ...Object.fromEntries(made.map(({ id }) => [id, freshCut(id)])) } : state.edits;
  cutFirst = false;
  put({ order: [...state.order, ...made.map((photo) => photo.id)], edits });
  // One at a time: decoding many large photos at once can exhaust a phone.
  for (const photo of made) {
    try {
      photo.thumb = await thumbnailOf(photo.file);
      const image = document.querySelector<HTMLElement>(`[data-id="${photo.id}"] .blank`);
      if (photo.thumb) image?.replaceWith(el("img", { src: photo.thumb, alt: "" }));
    } catch {
      // The worker reports the photo as unreadable.
    }
  }
}
function drop(id: string) {
  const at = state.order.indexOf(id);
  const order = state.order.filter((item) => item !== id);
  if (picked === id) picked = order[Math.min(at, order.length - 1)] ?? "";
  put({ order });
}

/* ---------- drawing the page ---------- */
const list = $("#list");
const rows = new Map<string, HTMLElement>();
function rowOf(id: string): HTMLElement {
  const known = rows.get(id);
  if (known) return known;
  const photo = photos.get(id)!;
  const row = el(
    "div",
    { class: "ph", "data-id": id },
    el(
      "button",
      { type: "button", onclick: () => { picked = id; update(); } },
      photo.thumb ? el("img", { src: photo.thumb, alt: "" }) : el("span", { class: "blank" }),
      el("span", {}, el("b", {}, photo.file.name), el("small", {})),
    ),
    el("button", { type: "button", class: "x", "aria-label": t("Quitar {0}", photo.file.name), onclick: () => drop(id) }, ""),
  );
  $(".x", row).append(line("M6 6l12 12M18 6L6 18", 18));
  rows.set(id, row);
  return row;
}
const current = (photo: Photo) => (photo.result?.sign === signOf(photo.id) && !artLate() ? photo.result : undefined);
/** The photo where faces are being looked for: what it has now may show a face that is about to be covered. */
let searched = "";
const settled = (photo: Photo) => !!current(photo) && searched !== photo.id;

/** "−92 %" for the narrow list; the footer says it in words. */
function short(before: number, after: number): string {
  const part = before ? Math.max(-99, Math.round((after / before - 1) * 100)) : 0;
  return t("{0} %", `${part > 0 ? "+" : part < 0 ? "−" : ""}${Math.abs(part)}`);
}
function drawList() {
  const wanted = state.order.map(rowOf);
  if (wanted.length !== list.children.length || wanted.some((row, at) => list.children[at] !== row)) list.replaceChildren(...wanted);
  for (const id of state.order) {
    const photo = photos.get(id)!;
    const row = rowOf(id);
    row.classList.toggle("on", id === picked);
    $("button", row).setAttribute("aria-current", String(id === picked));
    const made = current(photo);
    const note = $("small", row);
    if (photo.failed && !made) note.textContent = t("No se pudo abrir");
    else if (!made) note.textContent = t("{0} · trabajando…", bytes(photo.file.size));
    else {
      const more = made.blob.size > photo.file.size;
      note.replaceChildren(`${bytes(photo.file.size)} → ${bytes(made.blob.size)} `, el("em", { class: more ? "up" : "" }, short(photo.file.size, made.blob.size)));
    }
  }
}

const view = $("#view");
const compare = $("#cmp");
const cropBox = $("#crop");
const wait = $("#wait");
let shownBefore: ImageBitmap | null = null;
let wholeOf = "";
let wholeBitmap: { id: string; bitmap: ImageBitmap } | null = null;
let live: Crop | null = null;

function box(node: HTMLElement, size: Size) {
  node.style.setProperty("--r", String(size.width / size.height));
  node.style.setProperty("--w", String(size.width));
  node.style.setProperty("--dpr", String(devicePixelRatio || 1));
}
function drawStage() {
  const photo = photos.get(picked);
  const open = !!photo && state.order.includes(picked);
  $("#start").hidden = open;
  $("#dock").hidden = !open;
  const painting = mode === "back" && !!brush && !!maskOf(picked);
  /** Cropping, covering and painting work over the whole photo. */
  const over = mode === "crop" || mode === "cover" || painting;
  view.classList.toggle("full", open && !over && zoom === "full");
  app.dataset.mode = open ? mode : "";
  for (const [name, box] of [["crop", "ratios"], ["cover", "cover"], ["back", "back"], ["mark", "mark"]]) $(`#${box}-box`).hidden = !open || mode !== name;
  modes.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === mode)));
  $("#zoom").style.display = over ? "none" : "";
  const made = photo?.result;
  const fresh = photo && current(photo);
  cropBox.hidden = !open || !over || !photo?.source;
  compare.hidden = !open || over || !made || !photo?.before;
  wait.hidden = true;
  if (!open || !photo) return;

  if (photo.failed && !fresh) {
    wait.hidden = false;
    wait.textContent = photo.failed.error === "open"
      ? t("Este navegador no puede abrir esta foto. Puede estar dañada o ser de un tipo poco común.")
      : t("No alcanzó la memoria para esta foto. Prueba con un tamaño menor.");
    if (photo.failed.error === "open") compare.hidden = cropBox.hidden = true;
    return;
  }
  if (!fresh) {
    wait.hidden = false;
    wait.textContent = lacksMask(picked) ? (seeking === picked && got > 0 && got < 100 ? t("Preparando la herramienta, solo la primera vez: {0} %", got) : t("Quitando el fondo…")) : state.settings.format === "avif" ? t("Comprimiendo en AVIF, tarda un poco más…") : t("Comprimiendo…");
  }
  compare.classList.toggle("busy", !fresh);
  if (made && photo.before && !compare.hidden) {
    const { bitmap } = photo.before;
    box(compare, bitmap);
    const canvas = $<HTMLCanvasElement>("#before");
    if (shownBefore !== bitmap) {
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
      shownBefore = bitmap;
    }
    const after = $<HTMLImageElement>("#after");
    if (after.src !== made.url) after.src = made.url;
    $("#tag-before").textContent = t("Antes {0}", bytes(photo.file.size));
    $("#tag-after").textContent = t("Después {0}", bytes(made.blob.size));
  }
  if (over && photo.source) {
    $(".shade").hidden = frame.hidden = mode !== "crop";
    veils.hidden = mode !== "cover";
    $("#brush").hidden = !painting;
    if (mode === "cover") drawVeils();
    void drawWhole(photo);
  }
}

const veils = $("#veils");
let liveVeil: { at: number; part: Crop } | null = null;
/** Covers as they look on the turned photo. */
const coversSeen = (id: string): Crop[] => {
  const edit = editOf(id);
  const all = (edit.covers ?? []).map((cover) => seen(cover, edit));
  if (liveVeil) all[liveVeil.at] = liveVeil.part;
  return all;
};
function setCovers(id: string, all: Crop[], key = "") {
  const edit = editOf(id);
  setEdit(id, { ...edit, covers: all.map((part) => unseen(part, edit)) }, key);
}
function drawVeils() {
  const all = coversSeen(picked);
  while (veils.children.length > all.length) veils.lastElementChild!.remove();
  while (veils.children.length < all.length) {
    const at = veils.children.length;
    const veil = el(
      "div",
      { class: "veil", tabIndex: 0, role: "group", "aria-label": t("Zona tapada {0}: flechas para moverla, Mayús y flechas para cambiar su tamaño, Supr para quitarla", at + 1) },
      ...["nw", "ne", "sw", "se"].map((grip) => el("i", { "data-grip": grip })),
      el("button", { type: "button", "aria-label": t("Quitar zona {0}", at + 1), onclick: () => setCovers(picked, coversSeen(picked).filter((_, other) => other !== at)) }, line("M6 6l12 12M18 6L6 18", 18)),
    );
    veils.append(veil);
  }
  all.forEach(({ x, y, width, height }, at) => {
    (veils.children[at] as HTMLElement).style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${width * 100}%;height:${height * 100}%`;
  });
}

/** Everything that will go, in red over the photo. */
function drawBrush(photo: Photo, size: Size) {
  const edit = editOf(photo.id);
  const found = maskOf(photo.id);
  const canvas = $<HTMLCanvasElement>("#brush");
  if (!found || !edit.cut) return;
  const { width, height, alpha } = painted(found, edit.cut.strokes);
  const pixels = new ImageData(width, height);
  for (let at = 0; at < alpha.length; at++) pixels.data.set([224, 30, 60, (255 - alpha[at]) * 0.62], at * 4);
  const sheet = new OffscreenCanvas(width, height);
  sheet.getContext("2d")!.putImageData(pixels, 0, 0);
  const bitmap = sheet.transferToImageBitmap();
  canvas.width = size.width;
  canvas.height = size.height;
  drawPhoto(canvas.getContext("2d")!, bitmap, edit, { x: 0, y: 0, ...turned(bitmap, edit.turn) }, size);
  bitmap.close();
}

async function drawWhole(photo: Photo) {
  const edit = editOf(photo.id);
  box(cropBox, turned(photo.source!, edit.turn));
  const crop = live ?? edit.crop;
  cropBox.style.setProperty("--x", String(crop.x));
  cropBox.style.setProperty("--y", String(crop.y));
  cropBox.style.setProperty("--cw", String(crop.width));
  cropBox.style.setProperty("--ch", String(crop.height));
  if (wholeOf === wholeSign(photo.id)) return;
  if (wholeBitmap?.id !== photo.id) {
    const { width, height } = photo.source!;
    const scale = Math.min(1, 1800 / Math.max(width, height));
    const open = await askPhoto(photo.file);
    const bitmap = await createImageBitmap(open, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: "high",
    });
    open.close();
    if (picked !== photo.id) return bitmap.close();
    wholeBitmap?.bitmap.close();
    wholeBitmap = { id: photo.id, bitmap };
  }
  const now = editOf(photo.id);
  const size = turned(wholeBitmap.bitmap, now.turn);
  const canvas = $<HTMLCanvasElement>("#whole");
  canvas.width = size.width;
  canvas.height = size.height;
  const pen = canvas.getContext("2d");
  const all = { x: 0, y: 0, ...size };
  if (pen) {
    drawPhoto(pen, wholeBitmap.bitmap, now, all, size);
    if (mode === "cover") drawCovers(pen, coversSeen(photo.id), now.cover ?? "solid", size, all, size);
  }
  if (mode === "back") drawBrush(photo, size);
  wholeOf = wholeSign(photo.id);
}

const wholeSign = (id: string) => {
  const { turn, mirror, cover, cut } = editOf(id);
  return JSON.stringify([id, turn, mirror, mode === "cover" && [coversSeen(id), cover], mode === "back" && brush && [cut?.strokes, cut?.subject]]);
};

const NOTES: Record<string, string> = {
  same: t("Cada foto conserva su formato."),
  jpg: t("Se abre en cualquier parte. Lo transparente queda blanco."),
  webp: t("Más ligero que JPG y con transparencia. Ideal para páginas web."),
  avif: t("El más ligero. Tarda más y algunos programas aún no lo abren."),
  png: t("Para logos, capturas y dibujos. En fotos suele pesar más."),
};
function drawPanel() {
  const { settings } = state;
  const goal = goalOf(settings);
  $("#goals").querySelectorAll("button").forEach((button, at) => button.setAttribute("aria-pressed", String(GOALS[at].id === goal?.id)));
  $("#goal-note").textContent = goal?.note ?? t("Con tus propios ajustes.");
  segs.format.set(settings.format);
  segs.aim.set(settings.aim);
  $("#format-note").textContent = NOTES[settings.format];
  $("#quality-box").hidden = settings.aim !== "quality";
  $("#weight-box").hidden = settings.aim !== "weight";
  const quality = $<HTMLInputElement>("#quality");
  quality.value = String(settings.quality);
  quality.style.setProperty("--p", `${((settings.quality - 20) / 80) * 100}%`);
  const photo = photos.get(picked);
  const exact = settings.quality === 100 && (photo ? formatOf(settings.format, photo.file.type) !== "jpg" : settings.format !== "jpg");
  $("#quality-value").textContent = exact ? t("Sin pérdida") : String(settings.quality);
  for (const key of ["weight", "width", "height"] as const) {
    const input = $<HTMLInputElement>(`#${key}`);
    if (document.activeElement !== input) input.value = settings[key] ? String(settings[key]) : "";
  }
  const note = $("#size-note");
  const made = photo && current(photo);
  if (photo?.source && state.order.includes(picked)) {
    const size = live ? outputOf(photo.source, { ...editOf(picked), crop: live }, settings).size : (made?.size ?? outputOf(photo.source, editOf(picked), settings).size);
    const exact = editOf(picked).size;
    const small = exact && outputOf(photo.source, { ...editOf(picked), size: undefined }, { width: 0, height: 0 }).size.width < exact.width * 0.9;
    note.textContent = [t("Esta sale de {0} × {1} px.", size.width, size.height), made && !made.fits && (exact ? t("Con esta medida no baja a {0}. Prueba con WebP o quita la medida fija.", bytes(settings.weight * 1000)) : t("No se pudo bajar más.")), small && t("El recorte es más chico, así que se agrandó y puede verse borrosa.")].filter(Boolean).join(" ");
  } else note.textContent = t("Conserva la proporción y nunca agranda una foto.");
  const ratio = editOf(picked).ratio;
  $("#ratios").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === ratio)));
  $("#ratio-all").hidden = state.order.length < 2;
  const edit = editOf(picked);
  $<HTMLSelectElement>("#social").value = SOCIAL.find((item) => item.width === edit.size?.width && item.height === edit.size.height)?.id ?? "";

  segs.cover.set(edit.cover ?? "solid");
  $("#cover-warn").hidden = (edit.cover ?? "solid") === "solid";
  $<HTMLButtonElement>("#cover-none").disabled = !edit.covers?.length;

  setCutOn(!!edit.cut);
  $("#cut-more").hidden = !edit.cut;
  $("#cut-note").textContent = edit.cut
    ? settings.format === "jpg" && !edit.cut.color ? t("JPG no guarda transparencia: el fondo saldrá blanco.") : t("Se hace en tu equipo. Tu foto no se sube.")
    : t("Tu equipo hace el trabajo y tu foto no se sube. La primera vez se descarga la herramienta: 7 MB para personas o 46 MB para objetos.");
  segs.subject.set(edit.cut?.subject ?? "auto");
  segs.brush.set(brush);
  $("#cut-brush").hidden = !maskOf(picked);
  $("#brush-box").hidden = !brush || !maskOf(picked);
  $("#cut-all").hidden = state.order.length < 2;
  pickColor("cut", edit.cut?.color);

  const { mark } = state;
  segs.mark.set(mark.kind);
  $("#mark-text-box").hidden = mark.kind !== "text";
  $("#mark-logo-box").hidden = mark.kind !== "logo";
  $("#mark-logo-name").textContent = logo?.name ?? t("Elegir logo");
  $("#mark-more").hidden = mark.kind === "none" || (mark.kind === "logo" && !logo);
  $("#mark-colors").hidden = mark.kind !== "text";
  $("#mark-place").hidden = mark.tile;
  segs.tile.set(mark.tile ? "tile" : "one");
  const words = $<HTMLInputElement>("#mark-text");
  if (document.activeElement !== words) words.value = mark.text;
  $("#mark-place").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(Number(button.value) === mark.place)));
  for (const [key, low] of [["size", 4], ["strength", 10]] as const) {
    const input = $<HTMLInputElement>(`#mark-${key}`);
    input.value = String(mark[key]);
    input.style.setProperty("--p", `${((mark[key] - low) / (100 - low)) * 100}%`);
  }
  pickColor("mark", mark.color);
}
function pickColor(name: "cut" | "mark", color?: string) {
  let known = false;
  $(`#${name}-colors`).querySelectorAll("button").forEach((button) => {
    const on = button.value === color;
    button.setAttribute("aria-pressed", String(on));
    known ||= on;
  });
  const own = $<HTMLInputElement>(`#${name}-own`);
  own.parentElement!.dataset.on = String(!!color && !known);
}

function ready(): Photo[] {
  return state.order.map((id) => photos.get(id)!).filter(settled);
}
const failed = () => state.order.filter((id) => { const photo = photos.get(id)!; return photo.failed && !current(photo); }).length;
function drawFoot() {
  const total = state.order.length;
  const done = ready();
  const bad = failed();
  const waiting = total - done.length - bad;
  $("#count").textContent = total ? String(total) : "";
  $<HTMLButtonElement>("#empty").disabled = !total;
  const before = done.reduce((sum, photo) => sum + photo.file.size, 0);
  const after = done.reduce((sum, photo) => sum + photo.result!.blob.size, 0);
  const sum = $("#sum");
  sum.hidden = !total;
  if (waiting) sum.textContent = t("Van {0} de {1}", done.length, total);
  else sum.replaceChildren(`${bytes(before)} → ${bytes(after)} · `, el("strong", { class: after > before ? "up" : "" }, change(before, after)));
  const button = $<HTMLButtonElement>("#export");
  if (!button.dataset.state) {
    button.disabled = !done.length || waiting > 0;
    $("span", button).textContent = done.length + waiting > 1 ? t("Descargar {0} fotos", done.length + waiting) : t("Descargar foto");
  }
  const one = $<HTMLButtonElement>("#one");
  const photo = photos.get(picked);
  one.hidden = total < 2;
  one.disabled = !photo || !settled(photo);
}
function draw() {
  drawList();
  drawPanel();
  drawStage();
  drawFoot();
}

/* ---------- controls ---------- */
const segs = {
  format: bindSeg("format", (value) => set({ format: value as Settings["format"] })),
  aim: bindSeg("aim", (value) => set({ aim: value as Settings["aim"] })),
  cover: bindSeg("cover-style", (value) => setEdit(picked, { ...editOf(picked), cover: value as CoverStyle })),
  subject: bindSeg("cut-subject", (value) => {
    const edit = editOf(picked);
    if (edit.cut) setEdit(picked, { ...edit, cut: { ...edit.cut, subject: value as Subject } });
  }),
  brush: bindSeg("cut-brush", (value) => {
    brush = value as typeof brush;
    draw();
  }),
  mark: bindSeg("mark-kind", (value) => {
    setMark({ kind: value as Mark["kind"] });
    if (value === "text") $("#mark-text").focus();
  }),
  tile: bindSeg("mark-tile", (value) => setMark({ tile: value === "tile" })),
};
const app = $(".app");
const modes = [...document.querySelectorAll<HTMLButtonElement>("[data-mode]")].filter((node) => node.matches("button"));
const setCutOn = bindToggle("cut-on", (on) => {
  brush = "";
  setEdit(picked, { ...editOf(picked), cut: on ? { subject: "auto", color: "", strokes: [] } : undefined });
});
let zoom = "fit";
bindSeg("zoom", (value) => {
  zoom = value;
  drawStage();
  if (value === "full") view.scrollTo((view.scrollWidth - view.clientWidth) / 2, (view.scrollHeight - view.clientHeight) / 2);
});
$("#goals").replaceChildren(
  ...GOALS.map((goal) => el("button", { type: "button", class: "tile", onclick: () => put({ settings: goal.settings }) }, goal.name)),
);
$("#ratios").replaceChildren(
  ...RATIOS.map((ratio) =>
    el("button", {
      type: "button", class: "tile", value: ratio.id,
      onclick: () => {
        const source = photos.get(picked)?.source;
        if (!source) return;
        const edit = editOf(picked);
        setEdit(picked, { ...edit, size: undefined, ratio: ratio.id, crop: ratio.value ? centred(turned(source, edit.turn), ratio.value) : edit.crop });
      },
    }, ratio.name),
  ),
);
$("#weights").replaceChildren(
  ...[100, 200, 500, 1000, 2000].map((weight) => el("button", { type: "button", onclick: () => set({ weight }) }, bytes(weight * 1000))),
);
$("#quality").addEventListener("input", (event) => set({ quality: Number((event.target as HTMLInputElement).value) }, "quality"));
for (const key of ["weight", "width", "height"] as const) {
  const input = $<HTMLInputElement>(`#${key}`);
  input.addEventListener("input", () => {
    const value = Math.round(Number(input.value));
    if (key === "weight" ? value >= 5 && value <= 50_000 : value >= 0 && value <= 16_000) set({ [key]: value }, key);
  });
  input.addEventListener("blur", drawPanel);
}
$("#turn").addEventListener("click", () => setEdit(picked, turnRight(editOf(picked))));
$("#flip").addEventListener("click", () => setEdit(picked, flip(editOf(picked))));
function setMode(next: Mode) {
  mode = mode === next ? "" : next;
  brush = "";
  draw();
  if (mode === "crop") $("#frame").focus({ preventScroll: true });
}
modes.forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode as Mode)));
$("#crop-reset").addEventListener("click", () => setEdit(picked, { ...editOf(picked), crop: WHOLE, ratio: "free", size: undefined }));

const social = $<HTMLSelectElement>("#social");
social.append(el("option", { value: "" }, t("Sin medida fija")), ...SOCIAL.map(({ id, name, width, height }) => el("option", { value: id }, `${name} · ${width} × ${height}`)));
social.addEventListener("change", () => {
  const source = photos.get(picked)?.source;
  const edit = editOf(picked);
  const wanted = SOCIAL.find((item) => item.id === social.value);
  if (!source) return drawPanel();
  if (!wanted) return setEdit(picked, { ...edit, size: undefined, ratio: "free" });
  const { width, height } = wanted;
  setEdit(picked, { ...edit, size: { width, height }, ratio: wanted.id, crop: centred(turned(source, edit.turn), width / height) });
});
$("#ratio-all").addEventListener("click", () => {
  const { ratio, size } = editOf(picked);
  const value = ratioOf(picked);
  if (!value) return toast(t("Elige primero una proporción"));
  const edits = { ...state.edits };
  let missing = 0;
  for (const id of state.order) {
    const source = photos.get(id)?.source;
    if (!source) missing++;
    else if (id !== picked) edits[id] = { ...editOf(id), ratio, size, crop: centred(turned(source, editOf(id).turn), value) };
  }
  put({ edits });
  toast(missing ? t("Faltan fotos por abrir, repítelo en un momento") : t("Recorte {0} en {1} fotos", size ? `${size.width} × ${size.height}` : ratio, state.order.length));
});
$("#empty").addEventListener("click", () => {
  const { order } = state;
  picked = "";
  mode = "";
  put({ order: [] });
  toast(t("Lista vacía"), { name: t("Deshacer"), run: () => { picked = order[0]; put({ order }); } });
});

const cut = $("#cut");
let share = 50;
function setShare(value: number) {
  share = Math.max(0, Math.min(100, value));
  compare.style.setProperty("--c", `${share}%`);
  cut.setAttribute("aria-valuenow", String(Math.round(share)));
}
compare.addEventListener("pointerdown", (event) => {
  if (zoom === "full" && !(event.target as Element).closest("#cut")) return;
  const move = (at: PointerEvent) => {
    const { left, width } = compare.getBoundingClientRect();
    setShare(((at.clientX - left) / width) * 100);
  };
  move(event);
  compare.setPointerCapture(event.pointerId);
  compare.addEventListener("pointermove", move);
  const end = () => compare.removeEventListener("pointermove", move);
  compare.addEventListener("pointerup", end, { once: true });
  compare.addEventListener("pointercancel", end, { once: true });
});
cut.addEventListener("keydown", (event) => {
  const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, Home: -100, End: 100 }[event.key];
  if (!step) return;
  event.preventDefault();
  setShare(share + step);
});

const frame = $("#frame");
const ratioOf = (id: string) => {
  const { ratio, size } = editOf(id);
  return size ? size.width / size.height : (RATIOS.find((item) => item.id === ratio)?.value ?? 0);
};
frame.addEventListener("pointerdown", (event) => {
  const source = photos.get(picked)?.source;
  if (!source) return;
  const id = picked;
  const grip = (event.target as HTMLElement).dataset.grip ?? "";
  const start = editOf(id).crop;
  const { width, height } = cropBox.getBoundingClientRect();
  const size = turned(source, editOf(id).turn);
  frame.setPointerCapture(event.pointerId);
  const move = (at: PointerEvent) => {
    live = dragCrop(start, grip, (at.clientX - event.clientX) / width, (at.clientY - event.clientY) / height, ratioOf(id), size);
    drawStage();
    drawPanel();
  };
  const end = () => {
    frame.removeEventListener("pointermove", move);
    frame.removeEventListener("pointerup", end);
    frame.removeEventListener("pointercancel", end);
    const crop = live;
    live = null;
    if (crop) setEdit(id, { ...editOf(id), crop });
  };
  frame.addEventListener("pointermove", move);
  frame.addEventListener("pointerup", end);
  frame.addEventListener("pointercancel", end);
});
frame.addEventListener("keydown", (event) => {
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  const source = photos.get(picked)?.source;
  if (event.key === "Enter") return setMode("");
  if (!way || !source) return;
  event.preventDefault();
  const edit = editOf(picked);
  const crop = dragCrop(edit.crop, event.shiftKey ? "se" : "", way[0] * 0.01, way[1] * 0.01, ratioOf(picked), turned(source, edit.turn));
  setEdit(picked, { ...edit, crop }, "crop");
});

/* ---------- covering ---------- */
veils.addEventListener("pointerdown", (event) => {
  const target = event.target as HTMLElement;
  if (!photos.get(picked)?.source || target.closest("button")) return;
  const id = picked;
  const area = cropBox.getBoundingClientRect();
  const all = coversSeen(id);
  const veil = target.closest<HTMLElement>(".veil");
  const fresh = !veil;
  const at = veil ? [...veils.children].indexOf(veil) : all.length;
  const start = veil ? all[at] : { x: Math.min(0.97, (event.clientX - area.left) / area.width), y: Math.min(0.97, (event.clientY - area.top) / area.height), width: 0.001, height: 0.001 };
  const grip = target.dataset.grip ?? "";
  veils.setPointerCapture(event.pointerId);
  const move = (to: PointerEvent) => {
    const dx = (to.clientX - event.clientX) / area.width;
    const dy = (to.clientY - event.clientY) / area.height;
    let part: Crop;
    if (fresh) {
      const endX = Math.min(1, Math.max(0, start.x + dx));
      const endY = Math.min(1, Math.max(0, start.y + dy));
      part = { x: Math.min(start.x, endX), y: Math.min(start.y, endY), width: Math.abs(endX - start.x), height: Math.abs(endY - start.y) };
    } else part = dragCrop(start, grip, dx, dy);
    liveVeil = { at, part };
    drawStage();
  };
  const end = () => {
    veils.removeEventListener("pointermove", move);
    veils.removeEventListener("pointerup", end);
    veils.removeEventListener("pointercancel", end);
    const made = liveVeil?.part;
    liveVeil = null;
    // A tap on the photo is not a cover.
    if (!made || made.width < 0.008 || made.height < 0.008) return drawStage();
    const next = coversSeen(id);
    next[at] = made;
    setCovers(id, next);
  };
  veils.addEventListener("pointermove", move);
  veils.addEventListener("pointerup", end);
  veils.addEventListener("pointercancel", end);
});
veils.addEventListener("keydown", (event) => {
  const at = [...veils.children].indexOf(event.target as HTMLElement);
  if (at < 0) return;
  const all = coversSeen(picked);
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (event.key === "Delete" || event.key === "Backspace") all.splice(at, 1);
  else if (way) all[at] = dragCrop(all[at], event.shiftKey ? "se" : "", way[0] * 0.01, way[1] * 0.01);
  else return;
  event.preventDefault();
  setCovers(picked, all, way ? "cover" : "");
});
$("#cover-add").addEventListener("click", () => {
  setCovers(picked, [...coversSeen(picked), { x: 0.35, y: 0.42, width: 0.3, height: 0.16 }]);
  (veils.lastElementChild as HTMLElement | null)?.focus({ preventScroll: true });
});
$("#cover-none").addEventListener("click", () => setEdit(picked, { ...editOf(picked), covers: undefined }));
const facesButton = $<HTMLButtonElement>("#cover-faces");
facesButton.addEventListener("click", async () => {
  const photo = photos.get(picked);
  if (!photo || facesButton.disabled) return;
  facesButton.disabled = true;
  facesButton.textContent = t("Buscando…");
  searched = photo.id;
  drawFoot();
  try {
    const faces = await findFaces(photo.file);
    const edit = editOf(photo.id);
    // Searching twice must not cover the same face again.
    const old = edit.covers ?? [];
    const fresh = faces.filter((face) => !old.some((cover) => hides(cover, face))).map(coverOf);
    if (!faces.length) toast(t("No encontramos caras. Dibuja un cuadro sobre la que quieras tapar."));
    else if (!fresh.length) toast(t("Las caras que encontramos ya están tapadas"));
    else {
      setEdit(photo.id, { ...edit, covers: [...old, ...fresh], cover: old.length ? edit.cover : (edit.cover ?? "pixels") });
      toast(fresh.length === 1 ? t("Tapamos 1 cara. Revisa que no falte ninguna.") : t("Tapamos {0} caras. Revisa que no falte ninguna.", fresh.length));
    }
  } catch (error) {
    toast(whyOf(error) === "net" ? t("No se pudo descargar el buscador de caras. Revisa tu conexión.") : t("No se pudieron buscar caras en esta foto."));
  }
  searched = "";
  drawFoot();
  facesButton.disabled = false;
  facesButton.textContent = t("Buscar caras");
});

/* ---------- background ---------- */
function setCutColor(color: string, key = "") {
  const edit = editOf(picked);
  if (edit.cut) setEdit(picked, { ...edit, cut: { ...edit.cut, color } }, key);
}
$("#cut-colors").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (button) setCutColor(button.value);
});
$("#cut-own").addEventListener("input", (event) => setCutColor((event.target as HTMLInputElement).value, "cut-color"));
$("#cut-all").addEventListener("click", () => {
  const { cut } = editOf(picked);
  if (!cut) return;
  const edits = { ...state.edits };
  for (const id of state.order) if (id !== picked) edits[id] = { ...editOf(id), cut: { ...cut, strokes: editOf(id).cut?.strokes ?? [] } };
  put({ edits });
  toast(t("Quitando el fondo de {0} fotos", state.order.length));
});
const brushSize = $<HTMLInputElement>("#brush-size");
const drawBrushSize = () => brushSize.style.setProperty("--p", `${brushSize.value}%`);
brushSize.addEventListener("input", drawBrushSize);
drawBrushSize();
const paper = $<HTMLCanvasElement>("#brush");
paper.addEventListener("pointerdown", (event) => {
  const id = picked;
  const edit = editOf(id);
  if (!edit.cut || !brush) return;
  const keep = brush === "keep";
  const size = 0.004 + (Number(brushSize.value) / 100) ** 1.6 * 0.09;
  const area = paper.getBoundingClientRect();
  const pen = paper.getContext("2d")!;
  const points: number[] = [];
  const radius = size * Math.max(paper.width, paper.height);
  let lastX = 0;
  let lastY = 0;
  paper.setPointerCapture(event.pointerId);
  const dab = (at: PointerEvent) => {
    const x = (at.clientX - area.left) / area.width;
    const y = (at.clientY - area.top) / area.height;
    const point = unseen({ x, y, width: 0, height: 0 }, edit);
    pen.save();
    pen.lineCap = pen.lineJoin = "round";
    pen.lineWidth = radius * 2;
    // Clear first: painting red twice would make it darker.
    pen.globalCompositeOperation = "destination-out";
    pen.beginPath();
    pen.moveTo((points.length ? lastX : x) * paper.width, (points.length ? lastY : y) * paper.height);
    pen.lineTo(x * paper.width, y * paper.height);
    pen.stroke();
    if (!keep) {
      pen.globalCompositeOperation = "source-over";
      pen.strokeStyle = "rgb(224 30 60 / 0.62)";
      pen.stroke();
    }
    pen.restore();
    lastX = x;
    lastY = y;
    points.push(+point.x.toFixed(4), +point.y.toFixed(4));
  };
  dab(event);
  const end = () => {
    paper.removeEventListener("pointermove", dab);
    paper.removeEventListener("pointerup", end);
    paper.removeEventListener("pointercancel", end);
    const now = editOf(id);
    if (now.cut) setEdit(id, { ...now, cut: { ...now.cut, strokes: [...now.cut.strokes, { keep, size, points }] } });
  };
  paper.addEventListener("pointermove", dab);
  paper.addEventListener("pointerup", end);
  paper.addEventListener("pointercancel", end);
});

/* ---------- watermark ---------- */
$("#mark-text").addEventListener("input", (event) => setMark({ text: (event.target as HTMLInputElement).value }, "mark-text"));
$("#mark-id").addEventListener("click", () => {
  const day = new Date().toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });
  setMark({ text: t("Copia solo para este trámite, {0}", day), tile: true, size: 16, strength: 45, color: "#c8341f" });
  const words = $<HTMLInputElement>("#mark-text");
  words.value = state.mark.text;
});
$("#mark-logo").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    // The page draws an SVG at any size; other files open as photos.
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = file.type.includes("svg") ? 1200 / Math.max(image.naturalWidth || 1, image.naturalHeight || 1) : Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((image.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((image.naturalHeight || 1) * scale));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    logo = { id: crypto.randomUUID(), name: file.name, bitmap: await createImageBitmap(canvas) };
    update();
  } catch {
    toast(t("No se pudo abrir ese logo. Prueba con PNG, JPG o SVG."));
  } finally {
    URL.revokeObjectURL(url);
  }
});
$("#mark-place").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (button) setMark({ place: Number(button.value) });
});
for (const key of ["size", "strength"] as const) $(`#mark-${key}`).addEventListener("input", (event) => setMark({ [key]: Number((event.target as HTMLInputElement).value) }, `mark-${key}`));
$("#mark-colors").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (button) setMark({ color: button.value });
});
$("#mark-own").addEventListener("input", (event) => setMark({ color: (event.target as HTMLInputElement).value }, "mark-color"));

/* ---------- files in and out ---------- */
takeFiles((files) => void add(files));
startWith((what) => {
  const goal = GOALS.find((item) => item.id === what);
  if (goal) return put({ settings: goal.settings });
  if (what === "jpg" || what === "png") return put({ settings: { ...DEFAULTS, format: what } });
  // It opens with the first photo, and right away if there is one.
  const wanted = (["crop", "cover", "back", "mark"] as const).find((item) => item === what);
  if (wanted && mode !== wanted) setMode(wanted);
  if (wanted !== "back") return;
  if (!picked) cutFirst = true;
  else if (!editOf(picked).cut) setEdit(picked, freshCut(picked));
});

async function save(all: Photo[]) {
  const named = names(all.map((photo) => ({ name: photo.file.name, format: photo.result!.format })));
  await saveAll(all.map((photo, at) => ({ name: named[at], blob: photo.result!.blob })), `${t("fotos")}.zip`);
  const heavy = all.filter((photo) => !photo.result!.fits).length;
  if (heavy) toast(count(heavy, "{0} foto pasa del límite de peso", "{0} fotos pasan del límite de peso"));
}
const button = $<HTMLButtonElement>("#export");
button.addEventListener("click", () => {
  const all = ready();
  if (all.length && all.length + failed() === state.order.length) void work(button, t("Listo"), () => save(all));
});
button.addEventListener("settled", draw);
$("#one").addEventListener("click", async () => {
  const photo = photos.get(picked);
  if (!photo || !settled(photo)) return;
  try {
    await save([photo]);
  } catch (error) {
    console.error(error);
    toast(t("No se pudo descargar la foto."));
  }
});
draw();
