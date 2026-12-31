import { t } from "../../lib/i18n";
import { bytes, centred, change, dragCrop, flip, RATIOS, turned, turnRight, WHOLE, type Crop } from "../../lib/image/plan";
import type { Made, Trouble } from "../../lib/video/convert";
import {
  clock, DEFAULTS, formatOf, goalOf, GOALS, isAudio, mustEncode, planGif, planVideo, span, weightOf, WHOLE_CLIP,
  type Clip, type Format, type Settings, type Source,
} from "../../lib/video/plan";
import type { Ask, Reply } from "../../lib/video/video.worker";
import { saveFile } from "../../lib/files";
import { ZIP_LIMIT, zipBlobs } from "../../lib/video/zip";
import { takeFiles } from "../files";
import { startWith } from "../start";
import { $, bindSeg, el, History, line, store, toast } from "../ui";
import { Timeline } from "./timeline";

/** `load`: the worker itself did not download. */
type Fault = Trouble | "load";
interface Item {
  id: string;
  file: File;
  url: string;
  source?: Source;
  strip?: ImageBitmap;
  peaks?: Float32Array;
  /** Opened and drawn; nothing left to look at. */
  seen?: boolean;
  thumb?: string;
  trouble?: Fault;
  result?: Made & { sign: string; stems: Settings["stems"]; url: string; musicUrl?: string };
  failed?: { sign: string; trouble: Fault };
}
interface State {
  settings: Settings;
  order: string[];
  edits: Record<string, Clip>;
}

const FORMATS: { id: Format; name: string; note: string }[] = [
  { id: "same", name: t("Igual"), note: t("Conserva el formato y la calidad del original. El archivo puede guardar unos segundos de antes del corte.") },
  { id: "mp4", name: "MP4", note: t("Se abre en cualquier teléfono, televisión o computadora.") },
  { id: "webm", name: "WebM", note: t("Más ligero que MP4. Ideal para páginas web.") },
  { id: "gif", name: "GIF", note: t("Se mueve solo y sin sonido. Con pocos segundos y colores pesa menos.") },
  { id: "mp3", name: "MP3", note: t("Audio que se escucha en cualquier parte.") },
  { id: "m4a", name: "M4A", note: t("Audio AAC, suena mejor que MP3 con el mismo peso.") },
  { id: "ogg", name: "OGG", note: t("Audio Opus, el más ligero. El de las notas de voz de WhatsApp.") },
  { id: "wav", name: "WAV", note: t("Audio sin comprimir, para editar. Pesa mucho.") },
];

const KEY = "holi.video";
const items = new Map<string, Item>();
let state: State = { settings: readSettings(store.read(KEY)), order: [], edits: {} };
let picked = "";
let framing = false;
let shown: "before" | "after" | "music" = "before";

function readSettings(saved: unknown): Settings {
  const from = (saved && typeof saved === "object" ? saved : {}) as Partial<Settings>;
  const one = <T,>(value: unknown, all: readonly T[], other: T) => (all.includes(value as T) ? (value as T) : other);
  const number = (value: unknown, low: number, high: number, other: number) => (typeof value === "number" && value >= low && value <= high ? value : other);
  return {
    format: one(from.format, FORMATS.map((format) => format.id), DEFAULTS.format),
    stems: one(from.stems, ["all", "voice", "music", "both"] as const, DEFAULTS.stems),
    aim: one(from.aim, ["quality", "weight"] as const, DEFAULTS.aim),
    quality: Math.round(number(from.quality, 20, 100, DEFAULTS.quality)),
    weight: number(from.weight, 1, 4000, DEFAULTS.weight),
    size: one(from.size, [0, 1080, 720, 480], 0),
    fps: one(from.fps, [0, 60, 30, 24], 0),
    sound: one(from.sound, [96, 128, 192, 320], DEFAULTS.sound),
    gifWidth: one(from.gifWidth, [320, 480, 640, 800], DEFAULTS.gifWidth),
    gifFps: one(from.gifFps, [10, 14, 20, 25], DEFAULTS.gifFps),
  };
}

const history = new History(state, (value) => {
  state = value;
  if (!state.order.includes(picked)) pick(state.order[0] ?? "");
  update();
});
function put(change: Partial<State>, key = "") {
  state = { ...state, ...change };
  history.put(state, key);
  update();
}
const set = (change: Partial<Settings>, key = "") => put({ settings: { ...state.settings, ...change } }, key);
const clipOf = (id: string) => state.edits[id] ?? WHOLE_CLIP;
const setClip = (id: string, clip: Clip, key = "") => {
  shown = "before";
  put({ edits: { ...state.edits, [id]: clip } }, key);
};
function update() {
  store.write(KEY, state.settings);
  tidy();
  draw();
}
const current = () => (state.order.includes(picked) ? items.get(picked) : undefined);

/** Two states with the same sign make the same file. */
function signOf(item: Item, from = state): string {
  const { settings } = from;
  const format = item.source ? formatOf(item.source, settings) : settings.format;
  const { ratio: _, ...clip } = from.edits[item.id] ?? WHOLE_CLIP;
  const own = format === "gif" ? [settings.gifWidth, settings.gifFps]
    : isAudio(format) ? [settings.stems, format === "wav" ? 0 : settings.sound]
      : format === "same" ? [] : [settings.aim, settings.aim === "weight" ? settings.weight : settings.quality, settings.size, settings.fps];
  return JSON.stringify([format, own, isAudio(format) ? [clip.start, clip.end] : clip]);
}
const ready = (item: Item) => (item.result?.sign === signOf(item) ? item.result : undefined);
const failed = (item: Item) => item.trouble ?? (item.failed?.sign === signOf(item) ? item.failed.trouble : undefined);
const works = (item: Item) => !item.trouble && !(item.source && !item.source.audio && isAudio(formatOf(item.source, state.settings)));

const TROUBLES: Record<Fault, string> = {
  open: t("No pudimos abrir este archivo. Puede estar dañado o ser de un tipo que todavía no leemos."),
  read: t("Este navegador no puede leer este tipo de video o audio en tu equipo. Prueba con otro navegador, o elige «Igual» para solo recortarlo."),
  codec: t("Este navegador no puede crear ese formato. Prueba con otro formato o con Chrome o Edge."),
  net: t("No se pudo descargar lo necesario para separar la voz. Revisa tu conexión y vuelve a intentar."),
  load: t("No se pudo cargar una parte de Holi. Revisa tu conexión y vuelve a intentar, o recarga la página."),
  write: t("No se pudo terminar. Quizá no alcanzó la memoria: prueba con menos resolución o un trozo más corto."),
};

/* ---------- work in the background ---------- */
const start = () => new Worker(new URL("../../lib/video/video.worker.ts", import.meta.url), { type: "module" });
/** A worker that never arrived says nothing; one that broke says why. */
const unloaded = (event: ErrorEvent) => !event.message;
const AGAIN_IN = 1200;
/** WebCodecs needs a recent browser; without it nothing here can work. */
const able = typeof VideoDecoder !== "undefined" && typeof VideoEncoder !== "undefined";

let looker: Worker | null = null;
let looking = "";
const queue: string[] = [];
function lookNext() {
  if (looking) return;
  const id = queue.shift();
  const item = id && items.get(id);
  if (!id || !item) {
    if (queue.length) lookNext();
    return;
  }
  looking = id;
  look(item);
}
function look(item: Item, again = false) {
  const { id } = item;
  if (!looker) {
    looker = start();
    looker.onmessage = ({ data }: MessageEvent<Reply>) => looked(data);
    looker.onerror = (event) => {
      console.error(event.message || "The worker did not load");
      looker?.terminate();
      looker = null;
      if (unloaded(event) && !again) {
        // Often a stumble of the network: once more before giving up.
        setTimeout(() => { if (looking === id && !looker) look(item, true); }, AGAIN_IN);
        return;
      }
      const lost = items.get(looking);
      if (lost && !lost.source) lost.trouble = unloaded(event) ? "load" : "open";
      looking = "";
      draw();
      lookNext();
    };
  }
  // Undoing a removal looks again at what was left halfway.
  looker.postMessage({ id, kind: "look", file: item.file } satisfies Ask);
}
function looked(reply: Reply) {
  const item = items.get(reply.id);
  if (item) {
    if ("source" in reply) item.source = reply.source;
    if ("strip" in reply) {
      item.strip = reply.strip;
      const { width, height } = reply.thumb;
      const canvas = el("canvas", { width: 96, height: 96 });
      const scale = 96 / Math.min(width, height);
      canvas.getContext("2d")?.drawImage(reply.thumb, (96 - width * scale) / 2, (96 - height * scale) / 2, width * scale, height * scale);
      reply.thumb.close();
      item.thumb = canvas.toDataURL("image/jpeg", 0.8);
      rows.get(item.id)?.querySelector(".blank")?.replaceWith(el("img", { src: item.thumb, alt: "" }));
    }
    if ("peaks" in reply) item.peaks = reply.peaks;
    if ("trouble" in reply) item.trouble = reply.trouble;
    if (reply.id === picked && ("strip" in reply || "peaks" in reply)) timeline.paint(item.strip, item.peaks);
  }
  if ("seen" in reply || "trouble" in reply) {
    if (item) item.seen = true;
    looking = "";
    lookNext();
  }
  draw();
}

/** Work follows the list: what was removed stops and frees its memory, what came back continues. */
function tidy() {
  const kept = new Set(state.order);
  for (let at = queue.length - 1; at >= 0; at--) if (!kept.has(queue[at])) queue.splice(at, 1);
  if (looking && !kept.has(looking)) {
    looker?.terminate();
    looker = null;
    looking = "";
  }
  if (making && !kept.has(making.id)) making.stop(true);
  if (packing?.ids?.some((id) => !kept.has(id))) packing.abort(AGAIN);
  for (const item of items.values()) {
    if (!kept.has(item.id)) forget(item);
    else if (!item.seen && !item.trouble && looking !== item.id && !queue.includes(item.id)) queue.push(item.id);
  }
  lookNext();
}

/** What is being made now, or null. */
let making: { worker: Worker; id: string; part: number; fetching: boolean; at: number; total: number; splits: boolean; stop(goOn?: boolean): void } | null = null;
function make(item: Item, from: State, at: number, total: number, again = false): Promise<boolean> {
  return new Promise((resolve) => {
    const worker = start();
    const sign = signOf(item, from);
    const { settings } = from;
    // Only sound files can be split, whatever the panel says.
    const stems = isAudio(formatOf(item.source!, settings)) ? settings.stems : "all";
    const end = (kept: boolean) => {
      worker.terminate();
      making = null;
      resolve(kept);
    };
    const fail = (trouble: Fault) => {
      item.failed = { sign, trouble };
      end(true);
    };
    making = { worker, id: item.id, part: 0, fetching: false, at, total, splits: stems !== "all", stop: (goOn = false) => end(goOn) };
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ("part" in data) {
        if (making) Object.assign(making, { part: data.part, fetching: !!data.fetching });
        drawFoot();
        drawNote(item);
      } else if ("trouble" in data) fail(data.trouble);
      else if ("made" in data) {
        forget(item);
        item.failed = undefined;
        item.result = { ...data.made, sign, stems, url: URL.createObjectURL(data.made.blob), musicUrl: data.made.music && URL.createObjectURL(data.made.music) };
        end(true);
      }
    };
    worker.onerror = (event) => {
      console.error(event.message || "The worker did not load");
      if (!unloaded(event)) return fail("write");
      if (again) return fail("load");
      setTimeout(() => {
        // Cancelled or removed meanwhile: nothing to repeat.
        if (making?.worker === worker) resolve(make(item, from, at, total, true));
      }, AGAIN_IN);
    };
    worker.postMessage({ id: item.id, kind: "make", file: item.file, source: item.source!, clip: from.edits[item.id] ?? WHOLE_CLIP, settings } satisfies Ask);
    draw();
  });
}
function forget(item: Item) {
  if (item.result) URL.revokeObjectURL(item.result.url);
  if (item.result?.musicUrl) URL.revokeObjectURL(item.result.musicUrl);
  item.result = undefined;
}
const doing = () => (making!.fetching ? t("Preparando, {0}", t("{0} %", Math.round(making!.part * 100))) : t(making!.splits ? "Separando, {0}" : "Convirtiendo, {0}", t("{0} %", Math.round(making!.part * 100))));
const heavy = (made: Made) => made.blob.size + (made.music?.size ?? 0);
const wanted = () => state.order.map((id) => items.get(id)!).filter(works);

let busy = false;
/** Stops the ZIP being put together; `ids` are the files going in. */
let packing: (AbortController & { ids?: string[] }) | null = null;
const AGAIN = "again";
async function exportAll() {
  if (busy) return;
  const button = $<HTMLButtonElement>("#export");
  // Changes made while this runs are for the next time.
  const from = state;
  const list = wanted();
  const made = (item: Item) => item.result?.sign === signOf(item, from);
  const missing = list.filter((item) => !made(item));
  busy = true;
  framing = false;
  player.pause();
  try {
    for (const [at, item] of missing.entries()) {
      if (state.order.includes(item.id) && !(await make(item, from, at, missing.length))) return;
    }
    for (;;) {
      const done = list.filter((item) => state.order.includes(item.id) && made(item));
      if (!done.length) return;
      const files = filesOf(done);
      const short = done.some((item) => !item.result!.fits);
      if (files.length > 1 && files.reduce((sum, file) => sum + file.blob.size, 0) < ZIP_LIMIT) {
        const pack = (packing = Object.assign(new AbortController(), { ids: done.map((item) => item.id) }));
        drawFoot();
        let zip: Blob;
        try {
          zip = await zipBlobs(files, pack.signal);
          pack.signal.throwIfAborted();
        } catch (error) {
          // A file left the list meanwhile: pack the rest.
          if (pack.signal.reason === AGAIN) continue;
          throw error;
        }
        packing = null;
        await saveFile(done.length > 1 ? `${t("videos")}.zip` : `${baseOf(done[0])}.zip`, zip, files);
      } else {
        packing = null;
        for (const { name, blob } of files) await saveFile(name, blob);
      }
      if (short) toast(t("No se pudo bajar más."));
      break;
    }
    button.dataset.state = "ok";
    if (current() && ready(current()!)) shown = "after";
    setTimeout(() => { delete button.dataset.state; drawFoot(); }, 1800);
  } catch (error) {
    if (packing?.signal.aborted) return;
    console.error(error);
    toast(t("No se pudo guardar el archivo."));
  } finally {
    packing = null;
    busy = false;
    draw();
  }
}
const baseOf = (item: Item) => item.file.name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "-") || "video";
function filesOf(list: Item[]): { name: string; blob: Blob }[] {
  const used = new Set<string>();
  const all = list.flatMap((item) => {
    const { blob, music, ext, stems } = item.result!;
    const parts = [{ item, ext, blob, tail: stems !== "all" ? ` (${stems === "music" ? t("música") : t("voz")})` : "" }];
    return music ? [...parts, { item, ext, blob: music, tail: ` (${t("música")})` }] : parts;
  });
  return all.map(({ item, ext, blob, tail }) => {
    const base = baseOf(item) + tail;
    // The same name as the original would be easy to confuse with it.
    const first = `${base}.${ext}` === item.file.name ? `${base}-holi` : base;
    let next = `${first}.${ext}`;
    for (let copy = 2; used.has(next.toLowerCase()); copy++) next = `${first}-${copy}.${ext}`;
    used.add(next.toLowerCase());
    return { name: next, blob };
  });
}

/* ---------- opening ---------- */
const MEDIA = /\.(mp4|m4v|mov|webm|mkv|ts|mts|m2ts|mp3|m4a|m4b|aac|wav|ogg|oga|opus|flac)$/i;
function add(files: File[]) {
  if (!able) return toast(t("Tu navegador es muy antiguo para trabajar con video. Actualízalo y vuelve a intentar."));
  const good = files.filter((file) => /^(video|audio)\//.test(file.type) || MEDIA.test(file.name));
  if (good.length < files.length) toast(good.length ? t("Dejamos fuera los archivos que no son video ni audio") : t("Elige archivos de video o audio"));
  if (!good.length) return;
  const made = good.map((file): Item => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }));
  for (const item of made) items.set(item.id, item);
  pick(made[0].id);
  put({ order: [...state.order, ...made.map((item) => item.id)] });
}
function drop(id: string) {
  const at = state.order.indexOf(id);
  const order = state.order.filter((item) => item !== id);
  if (picked === id) pick(order[Math.min(at, order.length - 1)] ?? "");
  put({ order });
}
function pick(id: string) {
  if (picked === id) return;
  picked = id;
  framing = false;
  shown = "before";
}

/* ---------- drawing the page ---------- */
const list = $("#list");
const rows = new Map<string, HTMLElement>();
function rowOf(id: string): HTMLElement {
  const known = rows.get(id);
  if (known) return known;
  const item = items.get(id)!;
  const blank = el("span", { class: "blank" });
  blank.append(line(/^audio/.test(item.file.type) ? "M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z" : "M4 6h11v12H4zM15 10.5l5-3v9l-5-3", 22));
  const row = el(
    "div",
    { class: "ph", "data-id": id },
    el("button", { type: "button", onclick: () => { pick(id); draw(); } },
      item.thumb ? el("img", { src: item.thumb, alt: "" }) : blank,
      el("span", {}, el("b", {}, item.file.name), el("small", {}))),
    el("button", { type: "button", class: "x", "aria-label": t("Quitar {0}", item.file.name), onclick: () => drop(id) }, ""),
  );
  $(".x", row).append(line("M6 6l12 12M18 6L6 18", 18));
  rows.set(id, row);
  return row;
}
function drawNote(item: Item) {
  const note = $("small", rowOf(item.id));
  const made = ready(item);
  const bad = failed(item);
  note.className = bad ? "bad" : "";
  if (making?.id === item.id) note.textContent = doing();
  else if (made) {
    const part = Math.round((heavy(made) / item.file.size - 1) * 100);
    note.replaceChildren(`${bytes(item.file.size)} → ${bytes(heavy(made))} `, el("em", { class: part > 0 ? "up" : "" }, t("{0} %", `${part > 0 ? "+" : part < 0 ? "−" : ""}${Math.min(999, Math.abs(part))}`)));
  } else if (bad) note.textContent = bad === "open" || (bad === "load" && !item.source) ? t("No se pudo abrir") : t("No se pudo convertir");
  else if (!item.source) note.textContent = t("{0} · abriendo…", bytes(item.file.size));
  else if (!works(item)) note.textContent = t("No tiene sonido");
  else note.textContent = `${bytes(item.file.size)} · ${clock(item.source.duration, false)}`;
}
function drawList() {
  const want = state.order.map(rowOf);
  if (want.length !== list.children.length || want.some((row, at) => list.children[at] !== row)) list.replaceChildren(...want);
  for (const id of state.order) {
    const row = rowOf(id);
    row.classList.toggle("on", id === picked);
    $("button", row).setAttribute("aria-current", String(id === picked));
    drawNote(items.get(id)!);
  }
}

const player = $<HTMLVideoElement>("#player");
const screen = $("#screen");
const cropBox = $("#cropper-box");
const wait = $("#wait");
let live: Crop | null = null;
let unplayable = "";
let drags = 0;

const timeline = new Timeline({
  cut(cut, settled) {
    const item = current();
    if (!item?.source) return;
    const { duration } = item.source;
    // An untouched end stays open, so the last instant is never lost to rounding.
    const clip = { ...clipOf(item.id), start: cut.start, end: cut.end >= duration - 0.001 ? 0 : cut.end };
    const now = clipOf(item.id);
    // A whole drag is one step to undo.
    if (now.start !== clip.start || now.end !== clip.end) setClip(item.id, clip, `cut ${drags}`);
    if (settled) drags++;
  },
  seek(time) {
    showBefore();
    seek(time);
  },
});
/** Ask for one place at a time: a browser that is still seeking falls behind. */
let next: number | null = null;
function seek(time: number) {
  timeline.head(time);
  if (player.seeking) next = time;
  else player.currentTime = time;
}
player.addEventListener("seeked", () => {
  if (next === null) return tick();
  const time = next;
  next = null;
  player.currentTime = time;
});
function showBefore() {
  if (shown === "before") return;
  shown = "before";
  draw();
}

function drawStage() {
  const item = current();
  const source = item?.source;
  $("#start").hidden = !!item;
  $("#cutter").hidden = !source;
  wait.hidden = true;
  const made = item && ready(item);
  if (shown === "music" && !made?.music) shown = "after";
  if (!made) shown = "before";
  const after = !made || shown === "before" ? undefined : shown === "music" ? { ...made, url: made.musicUrl! } : made;
  const gif = after?.ext === "gif";
  const src = !item || gif ? "" : after ? after.url : item.url;
  if (player.dataset.src !== src) {
    // Going from voice to music keeps the place, to compare them.
    const place = after && item?.result?.musicUrl && [item.result.url, item.result.musicUrl].includes(player.dataset.src ?? "") ? player.currentTime : 0;
    player.dataset.src = src;
    if (src) player.src = src;
    else player.removeAttribute("src");
    if (!src) player.load();
    next = null;
    unplayable = "";
    if (place) player.currentTime = place;
    if (item && src === item.url && source) seek(span(clipOf(item.id), source.duration).start);
  }
  const moving = $<HTMLImageElement>("#moving");
  moving.hidden = !gif;
  if (gif && moving.src !== after!.url) moving.src = after!.url;

  const clip = item ? clipOf(item.id) : WHOLE_CLIP;
  player.muted = clip.mute && !after;
  const seen = !!source?.video && !(after && !after.width);
  screen.hidden = !item || !seen;
  $("#record").hidden = !source || seen;
  $("#record-name").textContent = item?.file.name ?? "";
  if (item && !source) {
    wait.hidden = false;
    wait.textContent = item.trouble ? TROUBLES[item.trouble] : t("Abriendo…");
  }
  if (!item || !source) return;
  const { format } = state.settings;
  // Better to say it before a click than after.
  const blind = !!source.video && !source.video.readable && !isAudio(format) && (format !== "same" || mustEncode(source, clip));
  const bad = failed(item) ?? (blind ? "read" : undefined);
  const fault = bad ? TROUBLES[bad] : unplayable && unplayable === src ? t("Este navegador no puede reproducirlo aquí, pero puedes recortarlo y convertirlo.") : "";
  if (fault) {
    wait.hidden = false;
    wait.textContent = fault;
  }

  if (seen) {
    const size = after ?? turned(source.video!, clip.turn);
    screen.style.setProperty("--r", String(size.width / size.height));
    screen.style.setProperty("--w", String(Math.max(size.width, 480)));
    screen.classList.toggle("side", !after && clip.turn % 2 === 1);
    screen.style.setProperty("--pose", after ? "" : `scaleX(${clip.mirror ? -1 : 1}) rotate(${clip.turn * 90}deg)`);
    const crop = live ?? clip.crop;
    cropBox.hidden = !!after || (!framing && crop.width === 1 && crop.height === 1);
    cropBox.toggleAttribute("data-idle", !framing);
    for (const [name, value] of [["--x", crop.x], ["--y", crop.y], ["--cw", crop.width], ["--ch", crop.height]] as const) cropBox.style.setProperty(name, String(value));
  }
  $("#which").hidden = !made;
  const third = $<HTMLButtonElement>('#shown [value="music"]');
  third.hidden = !made?.music;
  $("#shown").style.setProperty("--n", made?.music ? "3" : "2");
  $('#shown [value="after"]').textContent = made?.music ? t("Voz") : t("Resultado");
  segs.shown.set(shown);
  const cutter = $("#cutter");
  cutter.toggleAttribute("data-after", !!after);
  $("#track").inert = $(".times").inert = !!after;
  document.querySelectorAll<HTMLButtonElement>(".frames").forEach((button) => { button.hidden = !source.video; button.disabled = !!after; });
  const mute = $<HTMLButtonElement>("#mute");
  mute.hidden = !source.video || !source.audio;
  mute.disabled = !!after;
  mute.setAttribute("aria-pressed", String(clip.mute));
  $("#cropper").setAttribute("aria-pressed", String(framing));
  $("#cropper span").textContent = framing ? t("Listo") : t("Encuadrar");
  const { start: from, end } = span(clip, source.duration);
  timeline.draw(source.duration, { start: from, end });
  if (painted !== item.id) {
    painted = item.id;
    timeline.paint(item.strip, item.peaks);
  }
  tick();
}
let painted = "";
new ResizeObserver(() => {
  const item = current();
  if (item?.source) timeline.paint(item.strip, item.peaks);
}).observe($("#track"));

function drawPanel() {
  const { settings } = state;
  const item = current();
  const source = item?.source;
  const goal = goalOf(settings);
  $("#goals").querySelectorAll("button").forEach((button, at) => button.setAttribute("aria-pressed", String(GOALS[at].id === goal?.id)));
  $("#goal-note").textContent = goal?.note ?? t("Con tus propios ajustes.");
  $("#formats").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === settings.format)));
  const clip = item ? clipOf(item.id) : WHOLE_CLIP;
  $("#format-note").textContent = settings.format === "same" && source && mustEncode(source, clip)
    ? t("Al encuadrar o reflejar hay que volver a crear el video, en alta calidad.")
    : source && !source.video && !isAudio(settings.format) && settings.format !== "same"
      ? t("Este archivo es solo audio, así que saldrá en {0}.", formatOf(source, settings).toUpperCase())
      : FORMATS.find((format) => format.id === settings.format)!.note;
  // What really comes out: a recording never becomes a video.
  const real = source ? formatOf(source, settings) : settings.format;
  const video = real === "mp4" || real === "webm";
  $("#video-box").hidden = !video;
  $("#gif-box").hidden = real !== "gif";
  $("#stems-box").hidden = !isAudio(real);
  $("#stems-note").hidden = settings.stems === "all";
  $("#sound-box").hidden = !isAudio(real) || real === "wav";
  $("#quality-box").hidden = settings.aim !== "quality";
  $("#weight-box").hidden = settings.aim !== "weight";
  segs.aim.set(settings.aim);
  segs.size.set(String(settings.size));
  segs.fps.set(String(settings.fps));
  segs.gifWidth.set(String(settings.gifWidth));
  segs.gifFps.set(String(settings.gifFps));
  segs.sound.set(String(settings.sound));
  segs.stems.set(settings.stems);
  const quality = $<HTMLInputElement>("#quality");
  quality.value = String(settings.quality);
  quality.style.setProperty("--p", `${((settings.quality - 20) / 80) * 100}%`);
  $("#quality-value").textContent = settings.quality === 100 ? t("Sin pérdida si se puede") : String(settings.quality);
  const weight = $<HTMLInputElement>("#weight");
  if (document.activeElement !== weight) weight.value = String(settings.weight);
  $("#ratios-box").hidden = !framing || !source?.video;
  $("#ratios").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === clip.ratio)));
}

/** One line that says what will come out, or what came out. */
function forecast(item: Item): (string | Node)[] {
  const source = item.source!;
  const clip = clipOf(item.id);
  const { settings } = state;
  const made = ready(item);
  if (made) {
    if (made.music) return [`${t("Voz")} ${bytes(made.blob.size)} · ${t("Música")} ${bytes(made.music.size)}`];
    const size = made.width ? ` · ${made.width} × ${made.height}` : "";
    const late = made.copied && !isAudio(made.ext) && made.duration - span(clip, source.duration).length > 0.4;
    return [
      `${bytes(item.file.size)} → ${bytes(made.blob.size)}${size} · `, el("strong", { class: made.blob.size > item.file.size ? "up" : "" }, change(item.file.size, made.blob.size)),
      ...(made.fits ? [] : [` ${t("No se pudo bajar más.")}`]),
      ...(late ? [` ${t("Empieza {0} s antes para no perder calidad.", (made.duration - span(clip, source.duration).length).toFixed(1))}`] : []),
    ];
  }
  const format = formatOf(source, settings);
  if (format === "gif") {
    const gif = planGif(source, clip, settings);
    return [t("{0} cuadros de {1} × {2}", gif.frames, gif.size.width, gif.size.height), ...(gif.frames > 400 ? [`. ${t("Pesará mucho: recórtalo a pocos segundos.")}`] : [])];
  }
  const about = weightOf(source, clip, settings);
  const guess = about ? t("Pesará cerca de {0}", bytes(about)) : "";
  if (format !== "mp4" && format !== "webm") return [guess];
  const plan = planVideo(source, clip, settings);
  if (!plan.fits) return [t("Es muy largo para {0}. Recórtalo o sube el límite.", bytes(settings.weight * 1e6))];
  return [plan.copy ? t("Ya cumple: se copia sin perder calidad") : `${guess} · ${plan.size.width} × ${plan.size.height}`];
}
function drawFoot() {
  const total = state.order.length;
  $("#count").textContent = total ? String(total) : "";
  $<HTMLButtonElement>("#empty").disabled = !total;
  const list = wanted();
  const button = $<HTMLButtonElement>("#export");
  const label = $("span", button);
  const item = current();
  const sum = $("#sum");
  sum.hidden = !item?.source;
  if (item?.source && works(item)) sum.replaceChildren(...forecast(item));
  else if (item?.source) sum.textContent = t("Este video no tiene sonido.");
  $("#stop").hidden = !making && !packing;
  if (packing) {
    label.textContent = t("Guardando…");
    return;
  }
  if (making) {
    button.dataset.state = "run";
    button.disabled = false;
    button.style.setProperty("--done", String(making.part));
    const part = t("{0} %", Math.round(making.part * 100));
    label.textContent = making.total > 1 && !making.fetching ? t("{0} de {1}, {2}", making.at + 1, making.total, part) : doing();
    return;
  }
  if (button.dataset.state === "ok") {
    label.textContent = t("Listo");
    return;
  }
  delete button.dataset.state;
  button.disabled = busy || !list.length || list.some((one) => !one.source);
  const left = !list.length || list.some((one) => !ready(one));
  label.textContent = list.length > 1
    ? t(left ? "Convertir y descargar {0}" : "Descargar {0} archivos", list.length)
    : t(left ? "Convertir y descargar" : "Descargar de nuevo");
}
function draw() {
  drawList();
  drawPanel();
  drawStage();
  drawFoot();
}

/* ---------- playing ---------- */
function tick() {
  const item = current();
  if (!item?.source) return;
  const { duration } = item.source;
  const after = !!item.result && [item.result.url, item.result.musicUrl].includes(player.dataset.src);
  const { start: from, end, length } = span(clipOf(item.id), duration);
  const time = next ?? player.currentTime;
  if (!after) timeline.head(time);
  $("#now").replaceChildren(clock(time), el("span", {}, ` / ${clock(after ? item.result!.duration : duration)}`));
  if (!after && !player.paused && time >= end - 0.02) {
    player.pause();
    seek(from);
  }
  if (after && length) timeline.head(from + time);
}
let frameId = 0;
function follow() {
  tick();
  if (!player.paused) frameId = requestAnimationFrame(follow);
}
const playButton = $("#play");
player.addEventListener("play", () => {
  playButton.toggleAttribute("data-on", true);
  playButton.setAttribute("aria-label", t("Pausar"));
  cancelAnimationFrame(frameId);
  follow();
});
player.addEventListener("pause", () => {
  playButton.toggleAttribute("data-on", false);
  playButton.setAttribute("aria-label", t("Reproducir"));
});
player.addEventListener("error", () => {
  if (!player.getAttribute("src")) return;
  unplayable = player.dataset.src ?? "";
  drawStage();
});
player.addEventListener("loadedmetadata", tick);
function toggle() {
  const item = current();
  if (!item?.source || !player.getAttribute("src")) return;
  if (!player.paused) return player.pause();
  if (shown === "before") {
    const { start: from, end } = span(clipOf(item.id), item.source.duration);
    if (player.currentTime < from - 0.05 || player.currentTime >= end - 0.05) seek(from);
  }
  player.play().catch(() => undefined);
}
playButton.addEventListener("click", toggle);
screen.addEventListener("click", () => { if (!framing) toggle(); });
const here = (side: "start" | "end") => {
  showBefore();
  timeline.move(side, player.currentTime, true);
};
$("#here-start").addEventListener("click", () => here("start"));
$("#here-end").addEventListener("click", () => here("end"));
addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || !current()?.source) return;
  const target = event.target as HTMLElement;
  if (target.closest("input, textarea, select, .menu, #frame")) return;
  const key = event.key.toLowerCase();
  if (key === " " && !target.closest("button, a")) toggle();
  else if (key === "i") here("start");
  else if (key === "o") here("end");
  else if ((key === "arrowleft" || key === "arrowright") && !target.closest(".edge")) {
    showBefore();
    const step = (event.shiftKey ? 1 : 0.1) * (key === "arrowleft" ? -1 : 1);
    seek(Math.max(0, Math.min(current()!.source!.duration, (next ?? player.currentTime) + step)));
  } else return;
  event.preventDefault();
});

/* ---------- controls ---------- */
const segs = {
  shown: bindSeg("shown", (value) => { shown = value as typeof shown; player.pause(); framing = false; draw(); }),
  aim: bindSeg("aim", (value) => set({ aim: value as Settings["aim"] })),
  size: bindSeg("size", (value) => set({ size: Number(value) })),
  fps: bindSeg("fps", (value) => set({ fps: Number(value) })),
  gifWidth: bindSeg("gif-width", (value) => set({ gifWidth: Number(value) })),
  gifFps: bindSeg("gif-fps", (value) => set({ gifFps: Number(value) })),
  stems: bindSeg("stems", (value) => set({ stems: value as Settings["stems"] })),
  sound: bindSeg("sound", (value) => set({ sound: Number(value) })),
};
$("#goals").replaceChildren(...GOALS.map((goal) => el("button", { type: "button", class: "tile", onclick: () => put({ settings: goal.settings }) }, goal.name)));
$("#formats").replaceChildren(...FORMATS.map((format) => el("button", { type: "button", class: "tile", value: format.id, onclick: () => set({ format: format.id }) }, format.name)));
$("#weights").replaceChildren(...[8, 16, 25, 64, 100].map((weight) => el("button", { type: "button", onclick: () => set({ weight }) }, `${weight} MB`)));
$("#quality").addEventListener("input", (event) => set({ quality: Number((event.target as HTMLInputElement).value) }, "quality"));
const weight = $<HTMLInputElement>("#weight");
weight.addEventListener("input", () => {
  const value = Number(weight.value);
  if (value >= 1 && value <= 4000) set({ weight: value }, "weight");
});
weight.addEventListener("blur", drawPanel);
$("#ratios").replaceChildren(...RATIOS.map((ratio) => el("button", {
  type: "button", class: "tile", value: ratio.id,
  onclick: () => {
    const video = current()?.source?.video;
    if (!video) return;
    const clip = clipOf(picked);
    setClip(picked, { ...clip, ratio: ratio.id, crop: ratio.value ? centred(turned(video, clip.turn), ratio.value) : clip.crop });
  },
}, ratio.name)));
$("#crop-reset").addEventListener("click", () => setClip(picked, { ...clipOf(picked), crop: WHOLE, ratio: "free" }));
$("#turn").addEventListener("click", () => setClip(picked, { ...clipOf(picked), ...turnRight(clipOf(picked)) }));
$("#flip").addEventListener("click", () => setClip(picked, { ...clipOf(picked), ...flip(clipOf(picked)) }));
$("#mute").addEventListener("click", () => setClip(picked, { ...clipOf(picked), mute: !clipOf(picked).mute }));
$("#cropper").addEventListener("click", () => {
  framing = !framing;
  shown = "before";
  draw();
  if (framing) $("#frame").focus({ preventScroll: true });
});
$("#empty").addEventListener("click", () => {
  const { order } = state;
  making?.stop();
  packing?.abort();
  pick("");
  put({ order: [] });
  toast(t("Lista vacía"), { name: t("Deshacer"), run: () => { pick(order[0]); put({ order }); } });
});

const frame = $("#frame");
const ratioOf = (id: string) => RATIOS.find((item) => item.id === clipOf(id).ratio)?.value ?? 0;
frame.addEventListener("pointerdown", (event) => {
  const video = current()?.source?.video;
  if (!video || !framing) return;
  const id = picked;
  const grip = (event.target as HTMLElement).dataset.grip ?? "";
  const from = clipOf(id).crop;
  const { width, height } = cropBox.getBoundingClientRect();
  frame.setPointerCapture(event.pointerId);
  const move = (at: PointerEvent) => {
    live = dragCrop(from, grip, (at.clientX - event.clientX) / width, (at.clientY - event.clientY) / height, ratioOf(id), turned(video, clipOf(id).turn));
    drawStage();
  };
  const end = () => {
    frame.removeEventListener("pointermove", move);
    frame.removeEventListener("pointerup", end);
    frame.removeEventListener("pointercancel", end);
    const crop = live;
    live = null;
    if (crop) setClip(id, { ...clipOf(id), crop });
  };
  frame.addEventListener("pointermove", move);
  frame.addEventListener("pointerup", end);
  frame.addEventListener("pointercancel", end);
});
frame.addEventListener("keydown", (event) => {
  const video = current()?.source?.video;
  if (event.key === "Enter") return $("#cropper").click();
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!way || !video) return;
  event.preventDefault();
  const clip = clipOf(picked);
  setClip(picked, { ...clip, crop: dragCrop(clip.crop, event.shiftKey ? "se" : "", way[0] * 0.01, way[1] * 0.01, ratioOf(picked), turned(video, clip.turn)) }, "crop");
});

takeFiles(add);
startWith((what) => {
  const goal = GOALS.find((item) => item.id === what);
  if (goal) put({ settings: goal.settings });
});
$("#export").addEventListener("click", () => void exportAll());
$("#stop").addEventListener("click", () => {
  making?.stop();
  packing?.abort();
  toast(t("Cancelado"));
});
addEventListener("beforeunload", (event) => { if (making) event.preventDefault(); });
draw();
