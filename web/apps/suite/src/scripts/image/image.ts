import type { Done, Job, Reply } from "../../lib/image/image.worker";
import { drawPhoto } from "../../lib/image/draw";
import {
  bytes, centred, change, DEFAULTS, dragCrop, flip, formatOf, GOALS, goalOf, names, outputOf, RATIOS, turned, turnRight, UNTOUCHED,
  WHOLE, type Crop, type Edit, type Settings, type Size,
} from "../../lib/image/plan";
import { saveFile } from "../../lib/files";
import { $, bindSeg, el, History, line, store, toast, work } from "../ui";

interface Photo {
  id: string;
  file: File;
  thumb: string;
  source?: Size;
  result?: Done & { sign: string; url: string };
  before?: { sign: string; bitmap: ImageBitmap };
  failed?: { sign: string; error: "open" | "write" };
}
interface State {
  settings: Settings;
  order: string[];
  edits: Record<string, Edit>;
}

const KEY = "holi.image";
const photos = new Map<string, Photo>();
let state: State = { settings: readSettings(store.read(KEY)), order: [], edits: {} };
let picked = "";
let cropping = false;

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
const setEdit = (id: string, edit: Edit, key = "") => put({ edits: { ...state.edits, [id]: edit } }, key);

const shapeSign = (id: string) => {
  const { turn, mirror, crop } = editOf(id);
  return JSON.stringify([turn, mirror, crop, state.settings.width, state.settings.height, state.settings.format === "jpg"]);
};
const signOf = (id: string) => {
  const { format, aim, quality, weight } = state.settings;
  return JSON.stringify([shapeSign(id), format, aim, aim === "quality" ? quality : weight]);
};

/* ---------- work in the background ---------- */
const lanes: { worker: Worker; job: { id: string; sign: string; shape: string } | null }[] = [];
const most = Math.max(1, Math.min(matchMedia("(pointer: coarse)").matches ? 2 : 4, (navigator.hardwareConcurrency || 2) - 1));

function needs(id: string): boolean {
  const photo = photos.get(id);
  if (!photo) return false;
  const sign = signOf(id);
  if (photo.failed && (photo.failed.error === "open" || photo.failed.sign === sign)) return false;
  if (lanes.some((lane) => lane.job?.id === id)) return false;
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
    lane.worker.postMessage({ id, file: photo.file, edit: editOf(id), settings: state.settings, before } satisfies Job);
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
  draw();
  clearTimeout(resting);
  resting = window.setTimeout(pump, 140);
}

/* ---------- opening ---------- */
async function thumbnailOf(file: Blob): Promise<string> {
  const photo = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = 96 / Math.min(photo.width, photo.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  canvas.getContext("2d")?.drawImage(photo, (96 - photo.width * scale) / 2, (96 - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
  photo.close();
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : ""), "image/png"));
}
async function add(files: Iterable<File>) {
  const all = [...files];
  const good = all.filter((file) => file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name));
  if (good.length < all.length) toast(good.length ? "Dejamos fuera los archivos que no son fotos" : "Elige archivos de imagen");
  if (!good.length) return;
  const made = good.map((file): Photo => ({ id: crypto.randomUUID(), file, thumb: "" }));
  for (const photo of made) photos.set(photo.id, photo);
  picked = made[0].id;
  put({ order: [...state.order, ...made.map((photo) => photo.id)] });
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
    el("button", { type: "button", class: "x", "aria-label": `Quitar ${photo.file.name}`, onclick: () => drop(id) }, ""),
  );
  $(".x", row).append(line("M6 6l12 12M18 6L6 18", 18));
  rows.set(id, row);
  return row;
}
const current = (photo: Photo) => (photo.result?.sign === signOf(photo.id) ? photo.result : undefined);

/** "−92 %" for the narrow list; the footer says it in words. */
function short(before: number, after: number): string {
  const part = before ? Math.max(-99, Math.round((after / before - 1) * 100)) : 0;
  return `${part > 0 ? "+" : part < 0 ? "−" : ""}${Math.abs(part)} %`;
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
    if (photo.failed && !made) note.textContent = "No se pudo abrir";
    else if (!made) note.textContent = `${bytes(photo.file.size)} · trabajando…`;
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
  view.classList.toggle("full", open && !cropping && zoom === "full");
  $("#ratios-box").hidden = !open || !cropping;
  $("#cropper").setAttribute("aria-pressed", String(cropping));
  $("#cropper span").textContent = cropping ? "Listo" : "Recortar";
  $("#zoom").style.display = cropping ? "none" : "";
  const made = photo?.result;
  const fresh = photo && current(photo);
  cropBox.hidden = !open || !cropping || !photo?.source;
  compare.hidden = !open || cropping || !made || !photo?.before;
  wait.hidden = true;
  if (!open || !photo) return;

  if (photo.failed && !fresh) {
    wait.hidden = false;
    wait.textContent = photo.failed.error === "open"
      ? "Este navegador no puede abrir esta foto. Si es HEIC, expórtala como JPG desde tu teléfono."
      : "No alcanzó la memoria para esta foto. Prueba con un tamaño menor.";
    if (photo.failed.error === "open") compare.hidden = cropBox.hidden = true;
    return;
  }
  if (!fresh) {
    wait.hidden = false;
    wait.textContent = state.settings.format === "avif" ? "Comprimiendo en AVIF, tarda un poco más…" : "Comprimiendo…";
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
    $("#tag-before").textContent = `Antes ${bytes(photo.file.size)}`;
    $("#tag-after").textContent = `Después ${bytes(made.blob.size)}`;
  }
  if (cropping && photo.source) void drawCrop(photo);
}

async function drawCrop(photo: Photo) {
  const edit = editOf(photo.id);
  box(cropBox, turned(photo.source!, edit.turn));
  const crop = live ?? edit.crop;
  cropBox.style.setProperty("--x", String(crop.x));
  cropBox.style.setProperty("--y", String(crop.y));
  cropBox.style.setProperty("--cw", String(crop.width));
  cropBox.style.setProperty("--ch", String(crop.height));
  const sign = `${photo.id} ${edit.turn} ${edit.mirror}`;
  if (wholeOf === sign) return;
  if (wholeBitmap?.id !== photo.id) {
    const { width, height } = photo.source!;
    const scale = Math.min(1, 1800 / Math.max(width, height));
    const bitmap = await createImageBitmap(photo.file, {
      imageOrientation: "from-image",
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: "high",
    });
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
  if (pen) drawPhoto(pen, wholeBitmap.bitmap, now, { x: 0, y: 0, ...size }, size);
  wholeOf = `${photo.id} ${now.turn} ${now.mirror}`;
}

const NOTES: Record<string, string> = {
  same: "Cada foto conserva su formato.",
  jpg: "Se abre en cualquier parte. Lo transparente queda blanco.",
  webp: "Más ligero que JPG y con transparencia. Ideal para páginas web.",
  avif: "El más ligero. Tarda más y algunos programas aún no lo abren.",
  png: "Para logos, capturas y dibujos. En fotos suele pesar más.",
};
function drawPanel() {
  const { settings } = state;
  const goal = goalOf(settings);
  $("#goals").querySelectorAll("button").forEach((button, at) => button.setAttribute("aria-pressed", String(GOALS[at].id === goal?.id)));
  $("#goal-note").textContent = goal?.note ?? "Con tus propios ajustes.";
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
  $("#quality-value").textContent = exact ? "Sin pérdida" : String(settings.quality);
  for (const key of ["weight", "width", "height"] as const) {
    const input = $<HTMLInputElement>(`#${key}`);
    if (document.activeElement !== input) input.value = settings[key] ? String(settings[key]) : "";
  }
  const note = $("#size-note");
  const made = photo && current(photo);
  if (photo?.source && state.order.includes(picked)) {
    const size = live ? outputOf(photo.source, { ...editOf(picked), crop: live }, settings).size : (made?.size ?? outputOf(photo.source, editOf(picked), settings).size);
    note.textContent = `Esta sale de ${size.width} × ${size.height} px.${made && !made.fits ? " No se pudo bajar más." : ""}`;
  } else note.textContent = "Conserva la proporción y nunca agranda una foto.";
  const ratio = editOf(picked).ratio;
  $("#ratios").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === ratio)));
  $("#ratio-all").hidden = state.order.length < 2;
}

function ready(): Photo[] {
  return state.order.map((id) => photos.get(id)!).filter((photo) => current(photo));
}
function drawFoot() {
  const total = state.order.length;
  const done = ready();
  const bad = state.order.filter((id) => { const photo = photos.get(id)!; return photo.failed && !current(photo); }).length;
  const waiting = total - done.length - bad;
  $("#count").textContent = total ? String(total) : "";
  $<HTMLButtonElement>("#empty").disabled = !total;
  const before = done.reduce((sum, photo) => sum + photo.file.size, 0);
  const after = done.reduce((sum, photo) => sum + photo.result!.blob.size, 0);
  const sum = $("#sum");
  sum.hidden = !total;
  if (waiting) sum.textContent = `Van ${done.length} de ${total}`;
  else sum.replaceChildren(`${bytes(before)} → ${bytes(after)} · `, el("strong", {}, change(before, after)));
  const button = $<HTMLButtonElement>("#export");
  if (!button.dataset.state) {
    button.disabled = !done.length || waiting > 0;
    $("span", button).textContent = done.length + waiting > 1 ? `Descargar ${done.length + waiting} fotos` : "Descargar foto";
  }
  const one = $<HTMLButtonElement>("#one");
  const photo = photos.get(picked);
  one.hidden = total < 2;
  one.disabled = !photo || !current(photo);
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
};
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
        setEdit(picked, { ...edit, ratio: ratio.id, crop: ratio.value ? centred(turned(source, edit.turn), ratio.value) : edit.crop });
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
$("#cropper").addEventListener("click", () => {
  cropping = !cropping;
  draw();
  if (cropping) $("#frame").focus({ preventScroll: true });
});
$("#crop-reset").addEventListener("click", () => setEdit(picked, { ...editOf(picked), crop: WHOLE, ratio: "free" }));
$("#ratio-all").addEventListener("click", () => {
  const { ratio } = editOf(picked);
  const value = RATIOS.find((item) => item.id === ratio)?.value ?? 0;
  if (!value) return toast("Elige primero una proporción");
  const edits = { ...state.edits };
  let missing = 0;
  for (const id of state.order) {
    const source = photos.get(id)?.source;
    if (!source) missing++;
    else if (id !== picked) edits[id] = { ...editOf(id), ratio, crop: centred(turned(source, editOf(id).turn), value) };
  }
  put({ edits });
  toast(missing ? "Faltan fotos por abrir, repítelo en un momento" : `Recorte ${ratio} en ${state.order.length} fotos`);
});
$("#empty").addEventListener("click", () => {
  const { order } = state;
  picked = "";
  cropping = false;
  put({ order: [] });
  toast("Lista vacía", { name: "Deshacer", run: () => { picked = order[0]; put({ order }); } });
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
const ratioOf = (id: string) => RATIOS.find((item) => item.id === editOf(id).ratio)?.value ?? 0;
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
  if (event.key === "Enter") return $("#cropper").click();
  if (!way || !source) return;
  event.preventDefault();
  const edit = editOf(picked);
  const crop = dragCrop(edit.crop, event.shiftKey ? "se" : "", way[0] * 0.01, way[1] * 0.01, ratioOf(picked), turned(source, edit.turn));
  setEdit(picked, { ...edit, crop }, "crop");
});

/* ---------- files in and out ---------- */
document.querySelectorAll<HTMLInputElement>("[data-add]").forEach((input) =>
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])];
    input.value = "";
    void add(files);
  }),
);
addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.files ?? [])];
  if (files.length) void add(files);
});
const app = $(".app");
addEventListener("dragover", (event) => {
  event.preventDefault();
  app.classList.add("over");
});
addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) app.classList.remove("over");
});
addEventListener("drop", (event) => {
  event.preventDefault();
  app.classList.remove("over");
  void add(event.dataTransfer?.files ?? []);
});

async function save(all: Photo[]) {
  const named = names(all.map((photo) => ({ name: photo.file.name, format: photo.result!.format })));
  if (all.length === 1) return saveFile(named[0], all[0].result!.blob);
  const { zipSync } = await import("fflate");
  const files: Record<string, Uint8Array> = {};
  for (const [at, photo] of all.entries()) files[named[at]] = new Uint8Array(await photo.result!.blob.arrayBuffer());
  // Photos are already compressed: a second pass only costs time.
  await saveFile("fotos.zip", new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: "application/zip" }));
}
const button = $<HTMLButtonElement>("#export");
button.addEventListener("click", () => void work(button, "Listo", () => save(ready())));
button.addEventListener("settled", draw);
$("#one").addEventListener("click", async () => {
  const photo = photos.get(picked);
  if (!photo || !current(photo)) return;
  try {
    await save([photo]);
  } catch (error) {
    console.error(error);
    toast("No se pudo descargar la foto.");
  }
});
draw();
