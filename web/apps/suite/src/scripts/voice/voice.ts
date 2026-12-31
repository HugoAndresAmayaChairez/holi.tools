import font from "@fontsource-variable/onest/files/onest-latin-wght-normal.woff2?url";
import { t } from "../../lib/i18n";
import { saveFile } from "../../lib/files";
import { clock, type Source } from "../../lib/video/plan";
import { drawCaption, FONT, PLAIN, type Look, type Style } from "../../lib/voice/caption";
import { at as cueAt, grow, join, newId, reshape, rewrite, SHAPES, shift, split, textOf, toSrt, toText, toVtt, type Cue, type Length } from "../../lib/voice/cues";
import { SPOKEN, WEIGHS, type EngineId } from "../../lib/voice/engine";
import { hasModel } from "../../lib/voice/store";
import type { MediaAsk, MediaReply, VoiceTrouble } from "../../lib/voice/media.worker";
import type { Ask, Reply } from "../../lib/voice/voice.worker";
import { saveAll, takeFiles } from "../files";
import { startWith } from "../start";
import { $, bindSeg, bindToggle, el, History, line, store, toast, typing, type Memory } from "../ui";

type Out = "video" | "txt" | "srt" | "vtt";
/** What the screen shows of the file that is picked. */
type Step = "start" | "ready" | "run" | "done";
interface Prefs {
  lang: string;
  engine: EngineId;
  length: Length;
  style: Style;
  out: Out;
  times: boolean;
}
interface State {
  cues: Cue[];
  length: Length;
  /** What heard it. Texts kept from before may not know. */
  by?: EngineId;
}
/** One file of the list and everything that is known about it. */
interface Item {
  id: number;
  file: File;
  /** The same recording in a format the browser knows. */
  media: File;
  url: string;
  source: Source | null;
  /** Tells this file from another with the same name and size. */
  mark: string;
  step: "open" | "bad" | "ready" | "wait" | "run" | "done";
  /** Transcribe it as soon as it opens. */
  eager: boolean;
  engine: EngineId;
  lang: string;
  state: State;
  /** The finished text while another try is running: only a better one replaces it. */
  before: State | null;
  memory?: Memory<State>;
  /** What is happening to it and how much is done. */
  doing: string;
  part: number;
  /** The line over the main button, and the one where the text goes. */
  said: string;
  bad: boolean;
  hint: string;
}

const KEY = "holi.voice";
const WORK = "holi.voice.work";
const app = $(".voice");
const player = $<HTMLVideoElement>("#player");
const canvas = $<HTMLCanvasElement>("#caption");
const list = $("#cues");
const main = $<HTMLButtonElement>("#main");
const seek = $<HTMLInputElement>("#seek");
const sum = $("#sum");

const prefs: Prefs = read(store.read(KEY));
const items: Item[] = [];
/** The file on screen. The next three are its own, close at hand. */
let it: Item | null = null;
let step: Step = "start";
let source: Source | null = null;
let state: State = { cues: [], length: prefs.length };
let running: Item | null = null;
let burning: Item | null = null;
let looking: Item | null = null;
let here = false;

function read(saved: unknown): Prefs {
  const from = (saved && typeof saved === "object" ? saved : {}) as Partial<Prefs>;
  const look = (from.style ?? {}) as Partial<Style>;
  const one = <T,>(value: unknown, all: readonly T[], other: T) => (all.includes(value as T) ? (value as T) : other);
  const number = (value: unknown, low: number, high: number, other: number) => (typeof value === "number" && value >= low && value <= high ? value : other);
  return {
    lang: one(from.lang, ["auto", ...SPOKEN], "auto"),
    engine: one(from.engine, ["fast", "fine"] as const, "fast"),
    length: one(from.length, ["normal", "short", "word"] as const, "normal"),
    out: one(from.out, ["video", "txt", "srt", "vtt"] as const, "video"),
    times: from.times === true,
    style: {
      look: one(look.look, ["outline", "box", "pop"] as const, PLAIN.look),
      color: typeof look.color === "string" && /^#[0-9a-f]{6}$/i.test(look.color) ? look.color : PLAIN.color,
      size: number(look.size, 3, 14, PLAIN.size),
      place: number(look.place, 0.05, 0.95, PLAIN.place),
    },
  };
}
const keep = () => store.write(KEY, prefs);

/* ---------- work in progress ---------- */
/** The text stays in this browser so that closing the page by accident costs nothing. */
type Saved = { sign: string; length: Length; by?: EngineId; cues: [start: number, end: number, words: [string, number, number][]][] };
const KEPT = 12;
const signOf = ({ file, mark }: Item) => `${file.name}|${file.size}|${mark}`;
const round = (value: number) => Math.round(value * 1000) / 1000;
let later = 0;
const waiting = new Set<Item>();
let warned = false;
function saveNow(): void {
  clearTimeout(later);
  if (!waiting.size) return;
  const fresh = [...waiting].map((item): Saved => ({
    sign: signOf(item), length: item.state.length, by: item.state.by,
    cues: item.state.cues.map((cue) => [round(cue.start), round(cue.end), cue.words.map((word) => [word.text, round(word.start), round(word.end)])]),
  }));
  waiting.clear();
  const signs = new Set(fresh.map(({ sign }) => sign));
  const others = (store.read<Saved[]>(WORK) ?? []).filter(({ sign }) => !signs.has(sign));
  // Without room for all, the texts being worked on matter most.
  for (let old = Math.max(0, Math.min(KEPT - fresh.length, others.length)); old >= 0; old--) if (store.write(WORK, [...fresh, ...others.slice(0, old)])) return;
  if (!warned) toast(t("Este navegador no tiene espacio para guardar tus cambios. Descarga el texto antes de cerrar."));
  warned = true;
}
function saveWork(item: Item): void {
  clearTimeout(later);
  waiting.add(item);
  later = window.setTimeout(saveNow, 500);
}
addEventListener("pagehide", saveNow);
document.addEventListener("visibilitychange", () => document.hidden && saveNow());
function oldWork(item: Item): State | null {
  try {
    const work = (store.read<Saved[]>(WORK) ?? []).find(({ sign }) => sign === signOf(item));
    if (!work?.cues.length) return null;
    return {
      length: work.length in SHAPES ? work.length : "normal", by: work.by,
      cues: work.cues.map(([start, end, words]) => ({ id: newId(), start, end, words: words.map(([text, from, to]) => ({ text, start: from, end: to })) })),
    };
  } catch {
    return null;
  }
}

/* ---------- state ---------- */
/** The text on screen is always the text of its file. */
function hold(value: State): void {
  state = value;
  if (it) it.state = value;
}
const history = new History(state, (value) => {
  if (!it || step !== "done") return;
  hold(value);
  draw();
  paint();
  saveWork(it);
});
function put(change: Partial<State>, key = ""): void {
  // What is still arriving is not a text to correct yet.
  if (!it || step !== "done") return;
  hold({ ...state, ...change });
  history.put(state, key);
  draw();
  saveWork(it);
}
const swapCue = (id: number, ...fresh: Cue[]) => state.cues.flatMap((cue) => (cue.id === id ? fresh : [cue]));

const stepOf = (item: Item | null): Step =>
  !item ? "start" : item.step === "done" ? "done" : item.step === "run" || item.step === "wait" || item.eager ? "run" : "ready";
const pending = () => items.filter((item) => item.step === "ready" || (item.step === "open" && !item.eager));

/** Everything around the text. */
function paint(): void {
  const next = stepOf(it);
  if (next !== step) {
    step = next;
    list.querySelectorAll<HTMLElement>(".say").forEach((box) => editable(box));
  }
  app.dataset.step = next;
  $("#start").hidden = next !== "start";
  $("#watch").hidden = $("#script").hidden = next === "start";
  empty(!it || state.cues.length ? "" : it.hint);
  sum.textContent = it?.said ?? "";
  sum.classList.toggle("bad", !!it?.bad);
  paintMain();
  paintAgain();
  paintList();
}
const bytes = (value: number) => t("{0} MB", Math.round(value / 1e6));

async function paintEngine(): Promise<void> {
  const { engine } = prefs;
  const got = await hasModel(engine === "fast" ? "whisper-base-1" : "whisper-small-1");
  if (engine !== prefs.engine) return;
  here = got;
  const what = engine === "fast" ? t("Buena para voces claras.") : t("Se equivoca menos, pero tarda más del doble.");
  $("#engine-note").textContent = here ? `${what} ${t("Ya está descargada.")}` : `${what} ${t("La primera vez descarga {0}.", bytes(WEIGHS[engine]))}`;
}
/** With a text on screen, the same controls serve to try again. */
function paintAgain(): void {
  const again = $<HTMLButtonElement>("#again");
  again.hidden = step !== "done";
  const other = state.by && state.by !== prefs.engine;
  again.textContent = other ? (prefs.engine === "fine" ? t("Transcribir otra vez con Precisa") : t("Transcribir otra vez con Rápida")) : t("Volver a transcribir");
  again.classList.toggle("other", !!other);
}
const label = (text: string) => ($("span", main).textContent = text);
function paintMain(): void {
  const burns = !!it && burning === it;
  const working = step === "run" || burns;
  const many = pending().length;
  $("#stop").hidden = !working;
  $("#alone").hidden = step !== "ready" || it?.step === "bad" || many < 2;
  main.disabled = step === "start" || (step === "ready" && !many) || (step === "done" && !state.cues.length);
  if (working) {
    main.dataset.state = "run";
    main.style.setProperty("--done", String(it!.part));
    label(it!.doing);
    return;
  }
  delete main.dataset.state;
  main.style.removeProperty("--done");
  label(step !== "done" ? (many > 1 ? t("Transcribir los {0} archivos", many) : t("Transcribir")) : out() === "video" ? t("Descargar video") : t("Descargar {0}", out().toUpperCase()));
  const ready = done().length;
  $("#zip").hidden = step !== "done" || ready < 2 || out() === "video";
  $("#zip").textContent = t("Descargar los {0} textos en un ZIP", ready);
}
function empty(text: string): void {
  $("#empty-text").textContent = text;
  $("#empty").hidden = !text;
}
const done = () => items.filter((item) => item.step === "done" && item.state.cues.length);
function tell(item: Item, text = "", bad = false): void {
  item.said = text;
  item.bad = bad;
  if (item === it) {
    sum.textContent = text;
    sum.classList.toggle("bad", bad);
  }
}
/** Progress of one file, on its row and on the button when it is on screen. */
function progress(item: Item, doing: string, part = item.part): void {
  item.doing = doing;
  item.part = part;
  if (item === it) paintMain();
  paintRow(item);
}
const TROUBLE: Record<VoiceTrouble, string> = {
  open: t("No pudimos abrir ese archivo. Prueba con otro formato, como MP4 o MP3."),
  read: t("Este navegador no puede leer ese formato. Conviértelo a MP4 o MP3 e intenta de nuevo."),
  mute: t("Ese video no tiene sonido, así que no hay nada que transcribir."),
  converter: t("No se pudo descargar el convertidor para este formato. Revisa tu conexión y vuelve a agregar el archivo."),
  model: t("No se pudo descargar la herramienta de voz. Revisa tu conexión e intenta de nuevo."),
  memory: t("No alcanzó la memoria. Cierra otras pestañas o usa la transcripción rápida."),
  codec: t("Este navegador no puede crear el video. Prueba con Chrome o Edge en una computadora."),
  write: t("Algo falló a la mitad. Intenta de nuevo."),
};

/* ---------- threads ---------- */
/** A thread that answers one request at a time. Answers to anything but the last come too late to matter. */
function thread<A extends object, R>(make: () => Worker, hear: (reply: R) => void, broke: (trouble: VoiceTrouble) => void) {
  let worker: Worker | null = null;
  let job = 0;
  const drop = () => {
    job++;
    worker?.terminate();
    worker = null;
  };
  const ask = (what: A) => {
    if (!worker) {
      worker = make();
      worker.onmessage = ({ data }: MessageEvent<R & { job: number }>) => data.job === job && hear(data);
      worker.onerror = (event) => {
        event.preventDefault();
        drop();
        broke(/memory|allocat/i.test(event.message) ? "memory" : "write");
      };
    }
    worker.postMessage({ ...what, job: ++job });
  };
  return { ask, drop };
}
const media = () => new Worker(new URL("../../lib/voice/media.worker.ts", import.meta.url), { type: "module" });

/* ---------- listening, one file after another ---------- */
const ear = thread<Ask, Reply>(() => new Worker(new URL("../../lib/voice/voice.worker.ts", import.meta.url), { type: "module" }), hear, (trouble) => fell(trouble));
let began = 0;
let first = 0;
function transcribe(which: Item[]): void {
  for (const item of which) {
    if (item.step === "open") item.eager = true;
    else if (item.step === "ready") item.step = "wait";
    else if (item.step === "done") {
      if (item === it) {
        item.memory = history.save();
        history.reset(state);
      }
      item.step = "wait";
    } else continue;
    item.engine = prefs.engine;
    item.lang = prefs.lang;
    item.part = 0;
    item.doing = item.step === "open" ? t("Abriendo…") : t("En fila…");
    item.hint = item.step === "open" ? t("Abriendo…") : t("En fila: empieza cuando termine el anterior.");
    tell(item);
  }
  nextTurn();
  paint();
}
function nextTurn(): void {
  if (running) return;
  const item = items.find((other) => other.step === "wait");
  if (!item) return;
  running = item;
  began = first = 0;
  item.before = item.state.cues.length ? item.state : null;
  item.state = { cues: [], length: item.before?.length ?? prefs.length, by: item.engine };
  item.step = "run";
  item.hint = t("El texto aparecerá aquí conforme escuchamos tu archivo.");
  item.doing = t("Abriendo…");
  if (item === it) show(item);
  else paintRow(item);
  ear.ask({ file: item.media, engine: item.engine, lang: item.lang });
}
function hear(reply: Reply): void {
  const item = running;
  if (!item) return;
  if ("stage" in reply) {
    if (reply.stage === "model" && !here && !item.state.cues.length) {
      item.hint = t("Descargamos la herramienta de voz a tu navegador. Solo pasa la primera vez.");
      if (item === it) empty(item.hint);
    }
    progress(item, reply.stage === "model" && !here ? t("Descargando…") : t("Abriendo…"));
  } else if ("bytes" in reply) progress(item, here ? t("Abriendo…") : t("Descargando {0} de {1}", Math.round(reply.bytes / 1e6), bytes(reply.total)), reply.bytes / reply.total);
  else if ("words" in reply) {
    if (!began) {
      began = performance.now();
      void paintEngine();
    }
    const part = Math.min(1, reply.heard / item.source!.duration);
    item.state = { ...item.state, cues: grow(item.state.cues, reply.words, SHAPES[item.state.length]) };
    item.hint = t("El texto aparecerá aquí conforme escuchamos tu archivo.");
    if (item === it) {
      state = item.state;
      empty(state.cues.length ? "" : item.hint);
      draw();
      list.scrollTop = list.scrollHeight;
    }
    progress(item, t("Transcribiendo {0}%", Math.floor(part * 100)), part);
    pace(item, reply.heard);
  } else if ("done" in reply) heard();
  else fell(reply.trouble);
}
/** Says how long is left once two pieces have shown the pace. */
function pace(item: Item, sofar: number): void {
  if (!first) {
    first = sofar;
    return;
  }
  const speed = (sofar - first) / ((performance.now() - began) / 1000);
  const left = (item.source!.duration - sofar) / speed;
  if (sofar > first && left > 5) tell(item, left < 90 ? t("Falta menos de {0} minutos", Math.max(2, Math.ceil(left / 60))) : t("Faltan unos {0} minutos", Math.ceil(left / 60)));
}
/** The turn of a file is over, for better or worse: keeps the best text there is. */
function heard(said = "", bad = false): void {
  const item = running!;
  running = null;
  if (item.state.cues.length) {
    item.step = "done";
    // Undo brings back the text that this one replaces.
    item.memory = { past: item.before ? [item.before] : [], next: [] };
    item.before = null;
    saveWork(item);
  } else if (item.before) {
    item.state = item.before;
    item.before = null;
    item.step = "done";
    said ||= t("Esta vez no escuchamos voces, así que conservamos tu texto.");
    bad = true;
  } else {
    item.step = "ready";
    item.hint = said ? WAITING : t("No escuchamos voces en este archivo. Si las hay, prueba con la transcripción precisa.");
  }
  tell(item, said, bad);
  if (item === it) show(item);
  nextTurn();
  paint();
}
const WAITING = t("Elige el idioma y toca Transcribir.");
function fell(trouble: VoiceTrouble): void {
  if (!running) return;
  // Without the tool the others would fail as well.
  if (trouble === "model") items.filter((item) => item.step === "wait").forEach(leave);
  // A failed try is no reason to lose the text there was.
  if (running.before) running.state = { ...running.state, cues: [] };
  heard(TROUBLE[trouble], true);
}
/** Out of the queue, as it was before asking. */
function leave(item: Item): void {
  item.eager = false;
  if (item.step === "wait") item.step = item.state.cues.length ? "done" : "ready";
  item.hint = WAITING;
  tell(item);
  if (item === it) show(item);
}
$("#stop").addEventListener("click", () => {
  if (!it) return;
  if (burning === it) {
    burner.drop();
    burning = null;
    tell(it);
  } else if (running === it) {
    // Ending the thread is the only sure way to stop a model halfway.
    ear.drop();
    const partial = !it.before && it.state.cues.length > 0;
    // A second try that is cancelled must not cost the first text.
    if (it.before) it.state = { ...it.state, cues: [] };
    const old = !!it.before;
    heard(" ");
    tell(it);
    if (partial) toast(t("Nos quedamos con lo que ya estaba"));
    else if (old) toast(t("Conservamos el texto que ya tenías"));
  } else leave(it);
  void paintEngine();
  paint();
});
$("#again").addEventListener("click", () => it && burning !== it && transcribe([it]));
$("#alone").addEventListener("click", () => it && transcribe([it]));

/* ---------- opening ---------- */
const looker = thread<MediaAsk, MediaReply>(media, looked, (trouble) => looked({ trouble }));
function open(files: File[]): void {
  const fresh: Item[] = [];
  let known: Item | undefined;
  for (const file of files) {
    const same = [...items, ...fresh].find((item) => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified);
    if (same) {
      known ??= same;
      continue;
    }
    fresh.push({
      id: ++count, file, media: file, url: "", source: null, mark: "", step: "open", eager: false, engine: prefs.engine, lang: prefs.lang,
      state: { cues: [], length: prefs.length }, before: null, doing: t("Abriendo…"), part: 0, said: "", bad: false, hint: WAITING,
    });
  }
  items.push(...fresh);
  pick(fresh[0] ?? known ?? it);
  lookNext();
}
let count = 0;
function lookNext(): void {
  if (looking) return;
  looking = items.find((item) => item.step === "open") ?? null;
  if (looking) looker.ask({ kind: "look", file: looking.file });
}
function looked(reply: MediaReply): void {
  const item = looking;
  if (!item) return;
  if ("bytes" in reply) return progress(item, t("Descargando el convertidor…"), reply.bytes / reply.total);
  if ("part" in reply) return progress(item, t("Convirtiendo {0}%", Math.floor(reply.part * 100)), reply.part);
  if ("video" in reply) return;
  looking = null;
  if ("trouble" in reply) {
    item.step = "bad";
    item.eager = false;
    item.hint = TROUBLE[reply.trouble];
  } else {
    item.source = reply.source;
    item.mark = reply.mark;
    item.step = "ready";
    if (reply.media) {
      item.media = reply.media;
      URL.revokeObjectURL(item.url);
      item.url = "";
      if (reply.soundOnly) item.said = t("Este formato de video no se puede mostrar aquí. Sí puedes sacar el texto y los subtítulos SRT.");
    }
    const old = oldWork(item);
    if (old) {
      item.state = old;
      item.step = "done";
      if (item === it) toast(t("Recuperamos el texto que ya tenías"));
    } else if (item.eager) {
      item.step = "wait";
      item.doing = t("En fila…");
      item.hint = t("En fila: empieza cuando termine el anterior.");
    }
    item.eager = false;
  }
  if (item === it) show(item);
  lookNext();
  nextTurn();
  paint();
}
/** Puts a file on screen. */
function pick(item: Item | null): void {
  if (item === it) return paint();
  if (it?.step === "done") it.memory = history.save();
  show(item);
}
function show(item: Item | null): void {
  if (item !== it) player.pause();
  it = item;
  source = item?.source ?? null;
  state = item?.state ?? { cues: [], length: prefs.length };
  history.reset(state, item?.step === "done" ? item.memory : undefined);
  if (item) {
    item.url ||= URL.createObjectURL(item.media);
    if (player.src !== item.url) player.src = item.url;
    $("#file-name").textContent = $("#only").textContent = item.file.name;
    app.toggleAttribute("data-sound", source ? !source.video : !item.file.type.startsWith("video"));
    if (source?.video) $("#watch").style.setProperty("--ratio", String(source.video.width / source.video.height));
  } else {
    player.removeAttribute("src");
    player.load();
    app.removeAttribute("data-sound");
  }
  paintOut();
  paint();
  draw();
  list.scrollTop = item?.step === "run" ? list.scrollHeight : 0;
  wanted.dispatchEvent(new Event("input"));
}
function remove(gone: Item[]): void {
  saveNow();
  const place = it ? items.indexOf(it) : 0;
  for (const item of gone) {
    items.splice(items.indexOf(item), 1);
    fileRows.get(item.id)?.remove();
    fileRows.delete(item.id);
    URL.revokeObjectURL(item.url);
    if (item === looking) {
      looker.drop();
      looking = null;
    }
    if (item === burning) {
      burner.drop();
      burning = null;
    }
    if (item === running) {
      ear.drop();
      running = null;
    }
  }
  if (it && gone.includes(it)) show(items[Math.min(place, items.length - 1)] ?? null);
  lookNext();
  nextTurn();
  paint();
}
$("#clear").addEventListener("click", () => remove([...items]));
addEventListener("beforeunload", (event) => {
  if (running || burning) event.preventDefault();
});

/* ---------- the list of files ---------- */
const fileRows = new Map<number, HTMLElement>();
function paintList(): void {
  $("#count").textContent = items.length ? String(items.length) : "";
  for (const item of items) {
    if (!fileRows.has(item.id)) {
      const row = el("div", { class: "ph" },
        el("button", { type: "button", onclick: () => pick(item) }, el("span", { class: "blank" }), el("span", {}, el("b", { title: item.file.name }, item.file.name), el("small", {}))),
        el("button", { type: "button", class: "x", "aria-label": t("Quitar {0}", item.file.name), onclick: () => remove([item]) }, line("M6 6l12 12M18 6L6 18", 18)));
      fileRows.set(item.id, row);
      $("#list").append(row);
    }
    paintRow(item);
  }
}
const SOUND = "M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4";
const FILM = "M4 6h11v12H4zM15 10.5l5-3v9l-5-3";
function paintRow(item: Item): void {
  const row = fileRows.get(item.id);
  if (!row) return;
  row.classList.toggle("on", item === it);
  $("button", row).setAttribute("aria-current", String(item === it));
  const film = item.source ? !!item.source.video : item.file.type.startsWith("video");
  const icon = $(".blank", row);
  if (icon.dataset.film !== String(film)) {
    icon.dataset.film = String(film);
    icon.replaceChildren(line(film ? FILM : SOUND, 22));
  }
  const busy = item === burning || item.step === "run" || item.step === "wait" || (item.step === "open" && item === looking);
  const long = item.source ? clock(item.source.duration, false) : bytes(Math.max(1e6, item.file.size));
  const note = $("small", row);
  note.textContent = busy ? item.doing : item.step === "bad" ? (item.hint === TROUBLE.mute ? t("Sin sonido") : t("No se pudo abrir")) : item.step === "done" ? `${long} · ${t("Listo")}` : item.step === "open" ? t("Abriendo…") : long;
  row.classList.toggle("ok", item.step === "done" && !busy);
  row.classList.toggle("bad", item.step === "bad");
  row.style.setProperty("--done", String(busy && item.step !== "wait" ? item.part : 0));
}

/* ---------- the text ---------- */
const rows = new Map<number, { row: HTMLElement; cue: Cue }>();
function editable(box: HTMLElement): void {
  if (step !== "done") return box.removeAttribute("contenteditable");
  box.setAttribute("contenteditable", "plaintext-only");
  // Older browsers only know the plain word.
  if (box.contentEditable !== "plaintext-only") box.setAttribute("contenteditable", "true");
}
function makeRow(id: number): HTMLElement {
  const box = el("div", { class: "say", role: "textbox", "aria-label": t("Texto del subtítulo"), spellcheck: true });
  box.lang = prefs.lang === "auto" ? "" : prefs.lang;
  const now = () => state.cues.find((cue) => cue.id === id)!;
  const time = (which: "start" | "end") => {
    const input = el("input", { inputmode: "decimal", autocomplete: "off", "data-time": which, "aria-label": which === "start" ? t("Inicio") : t("Final") });
    input.addEventListener("change", () => {
      const value = seconds(input.value);
      const cue = now();
      if (value !== null) {
        const place = state.cues.indexOf(cue);
        const low = state.cues[place - 1]?.end ?? 0;
        const high = state.cues[place + 1]?.start ?? source!.duration;
        const start = which === "start" ? Math.min(Math.max(value, low), cue.end - 0.1) : cue.start;
        const end = which === "end" ? Math.max(Math.min(value, high), cue.start + 0.1) : cue.end;
        put({ cues: swapCue(id, shift(cue, start, end)) });
      }
      input.value = clock(now()[which]);
    });
    return input;
  };
  box.addEventListener("input", () => put({ cues: swapCue(id, rewrite(now(), box.textContent ?? "")) }, `text${id}`));
  box.addEventListener("focus", () => {
    const cue = now();
    if (player.paused && (player.currentTime < cue.start || player.currentTime >= cue.end)) player.currentTime = cue.start + 0.01;
  });
  box.addEventListener("blur", () => {
    const cue = now() as Cue | undefined;
    // A row that was just joined to the one above loses the focus on its way out.
    if (!cue) return;
    if (!textOf(cue)) omit(id);
    else box.textContent = textOf(cue);
  });
  box.addEventListener("paste", (event) => {
    event.preventDefault();
    event.stopPropagation();
    document.execCommand("insertText", false, (event.clipboardData?.getData("text/plain") ?? "").replace(/\s+/g, " "));
  });
  box.addEventListener("keydown", (event) => {
    const place = state.cues.findIndex((cue) => cue.id === id);
    const caret = caretIn(box);
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.isComposing) return;
      const before = (box.textContent ?? "").slice(0, caret).split(/\s+/).filter(Boolean).length;
      const [a, b] = split(now(), before);
      if (!b) return;
      put({ cues: swapCue(id, a, b) });
      enter(b.id, 0);
    } else if (event.key === "Backspace" && caret === 0 && getSelection()?.isCollapsed && place > 0) {
      event.preventDefault();
      const other = state.cues[place - 1];
      const length = textOf(other).length + 1;
      put({ cues: swapCue(id).map((cue) => (cue.id === other.id ? join(other, state.cues[place]) : cue)) });
      enter(other.id, length);
    } else if (event.key === "ArrowUp" && caret === 0 && place > 0) {
      event.preventDefault();
      enter(state.cues[place - 1].id, Infinity);
    } else if (event.key === "ArrowDown" && caret >= (box.textContent ?? "").length && place < state.cues.length - 1) {
      event.preventDefault();
      enter(state.cues[place + 1].id, 0);
    } else if (event.key === "Escape") box.blur();
  });
  const row = el("li", {},
    el("button", { type: "button", class: "at", title: t("Escuchar desde aquí"), onclick: () => {
      player.currentTime = now().start + 0.01;
      void player.play();
    } }),
    box,
    el("button", { type: "button", class: "x", "aria-label": t("Quitar este subtítulo"), title: t("Quitar este subtítulo"), onclick: () => omit(id) }, line("M6 6l12 12M18 6 6 18", 18)),
    el("div", { class: "when" }, time("start"), t("a"), time("end")),
  );
  editable(box);
  return row;
}
function omit(id: number): void {
  put({ cues: swapCue(id) });
}
function enter(id: number, caret: number): void {
  const box = rows.get(id)?.row.querySelector<HTMLElement>(".say");
  if (!box) return;
  box.focus();
  const text = box.firstChild;
  if (text) getSelection()?.collapse(text, Math.min(caret, text.textContent!.length));
}
function caretIn(box: HTMLElement): number {
  const range = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0) : null;
  if (!range || !box.contains(range.startContainer)) return 0;
  const before = range.cloneRange();
  before.selectNodeContents(box);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().length;
}
/** "1:05.3", "65.3" or "1:02:05". */
function seconds(text: string): number | null {
  const parts = text.trim().replace(",", ".").split(":").map(Number);
  if (!text.trim() || parts.length > 3 || parts.some((part) => !(part >= 0))) return null;
  return parts.reduce((all, part) => all * 60 + part, 0);
}

function draw(): void {
  const { cues } = state;
  const alive = new Set(cues.map((cue) => cue.id));
  for (const [id, { row }] of rows) if (!alive.has(id)) {
    row.remove();
    rows.delete(id);
  }
  // Only the rows that changed are touched, so the caret stays where it was.
  let before: Element | null = null;
  for (const cue of cues) {
    let known = rows.get(cue.id);
    if (!known) rows.set(cue.id, (known = { row: makeRow(cue.id), cue: undefined as unknown as Cue }));
    const { row } = known;
    if (known.cue !== cue) {
      known.cue = cue;
      const box = $(".say", row);
      const text = textOf(cue);
      if (document.activeElement !== box || (box.textContent ?? "").split(/\s+/).filter(Boolean).join(" ") !== text) box.textContent = text;
      $(".at", row).textContent = clock(cue.start, false);
      row.querySelectorAll<HTMLInputElement>("[data-time]").forEach((input) => {
        if (document.activeElement !== input) input.value = clock(cue[input.dataset.time as "start" | "end"]);
      });
    }
    const wanted: Element | null = before ? before.nextElementSibling : list.firstElementChild;
    if (wanted !== row) list.insertBefore(row, wanted);
    before = row;
  }
  length.set(state.length);
  paintMain();
  frame();
}

/* ---------- player ---------- */
let lit: HTMLElement | null = null;
function frame(): void {
  const now = player.currentTime;
  const total = source?.duration || player.duration || 0;
  if (document.activeElement !== seek || !player.paused) seek.value = String(total ? now / total : 0);
  seek.style.setProperty("--p", `${Number(seek.value) * 100}%`);
  $("#now").textContent = `${clock(now, false)} / ${clock(total, false)}`;
  const cue = cueAt(state.cues, now);
  const row = (cue && rows.get(cue.id)?.row) ?? null;
  if (row !== lit) {
    lit?.classList.remove("on");
    row?.classList.add("on");
    lit = row;
    if (row && !player.paused && !list.contains(document.activeElement)) row.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  paintCaption(cue, now);
}
function paintCaption(cue: Cue | undefined, now: number): void {
  if (!source?.video) {
    // Nothing of the file before may stay on this one.
    canvas.width = canvas.height = 0;
    return;
  }
  const scale = Math.min(2, devicePixelRatio);
  const width = Math.round(canvas.clientWidth * scale);
  const height = Math.round(canvas.clientHeight * scale);
  if (!width || !height) return;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const pen = canvas.getContext("2d")!;
  pen.clearRect(0, 0, width, height);
  // While choosing a style there must be something to look at.
  const shown = cue ?? (player.paused && step === "done" ? state.cues.find((other) => other.start >= now) ?? state.cues[state.cues.length - 1] : undefined);
  if (shown) drawCaption(pen, width, height, shown, cue ? now : shown.start, prefs.style, SHAPES[state.length]);
}
let looping = 0;
function loop(): void {
  frame();
  looping = player.paused ? 0 : requestAnimationFrame(loop);
}
const play = $("#play");
play.addEventListener("click", () => (player.paused ? void player.play() : player.pause()));
player.addEventListener("play", () => {
  play.dataset.on = "";
  play.setAttribute("aria-label", t("Pausar"));
  if (!looping) loop();
});
player.addEventListener("pause", () => {
  delete play.dataset.on;
  play.setAttribute("aria-label", t("Reproducir"));
});
for (const event of ["seeked", "loadeddata", "timeupdate"]) player.addEventListener(event, () => player.paused && frame());
seek.addEventListener("input", () => {
  player.currentTime = Number(seek.value) * (source?.duration || player.duration || 0);
});
addEventListener("keydown", (event) => {
  if (event.code !== "Space" || typing(event.target) || step === "start" || (event.target as Element).closest?.("button, select, a, label")) return;
  event.preventDefault();
  play.click();
});
new ResizeObserver(frame).observe(canvas);
void new FontFace(FONT, `url(${font})`, { weight: "100 900" }).load().then((face) => {
  document.fonts.add(face);
  frame();
}, console.warn);

canvas.addEventListener("pointerdown", (event) => {
  if (step !== "done") return;
  canvas.setPointerCapture(event.pointerId);
  const box = canvas.getBoundingClientRect();
  const from = event.clientY;
  const was = prefs.style.place;
  const move = (next: PointerEvent) => setStyle({ place: Math.min(0.95, Math.max(0.05, was + (next.clientY - from) / box.height)) });
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("lostpointercapture", () => canvas.removeEventListener("pointermove", move), { once: true });
});

/* ---------- find and change ---------- */
const find = $("#find");
const wanted = $<HTMLInputElement>("#find-text");
find.addEventListener("click", () => {
  const box = $("#replace");
  box.hidden = !box.hidden;
  find.setAttribute("aria-expanded", String(!box.hidden));
  if (!box.hidden) wanted.focus();
});
const pattern = () => new RegExp(wanted.value.trim().replace(/\s+/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
const found = () => (wanted.value.trim() ? state.cues.reduce((all, cue) => all + (textOf(cue).match(pattern())?.length ?? 0), 0) : 0);
wanted.addEventListener("input", () => {
  const many = found();
  $<HTMLButtonElement>("#swap").disabled = !many;
  $("#swap").textContent = many ? t("Cambiar {0}", many) : t("Cambiar");
});
$("#replace").addEventListener("submit", (event) => {
  event.preventDefault();
  if (step !== "done" || !found()) return;
  const text = $<HTMLInputElement>("#new-text").value.trim();
  put({ cues: state.cues.map((cue) => rewrite(cue, textOf(cue).replace(pattern(), () => text))).filter((cue) => cue.words.length) });
  wanted.dispatchEvent(new Event("input"));
});

/* ---------- settings ---------- */
const lang = $<HTMLSelectElement>("#lang");
lang.value = prefs.lang;
lang.addEventListener("change", () => {
  prefs.lang = lang.value;
  keep();
});
bindSeg("engine", (value) => {
  prefs.engine = value as EngineId;
  keep();
  paintAgain();
  void paintEngine();
}).set(prefs.engine);
void paintEngine();
const length = bindSeg("length", (value) => {
  prefs.length = value as Length;
  keep();
  put({ length: prefs.length, cues: reshape(state.cues, SHAPES[prefs.length]) });
});
length.set(prefs.length);

const size = $<HTMLInputElement>("#size");
const place = $<HTMLInputElement>("#place");
const own = $("#own");
const looks = $("#looks").querySelectorAll<HTMLButtonElement>("button");
const colors = $("#colors").querySelectorAll<HTMLButtonElement>("button");
function setStyle(change: Partial<Style>): void {
  prefs.style = { ...prefs.style, ...change };
  keep();
  paintStyle();
  if (player.paused) frame();
}
function paintStyle(): void {
  const { style } = prefs;
  looks.forEach((button) => button.setAttribute("aria-pressed", String(button.value === style.look)));
  colors.forEach((button) => button.setAttribute("aria-pressed", String(button.value === style.color)));
  own.dataset.on = String(![...colors].some((button) => button.value === style.color));
  size.value = String(style.size);
  place.value = String(style.place);
  for (const range of [size, place]) range.style.setProperty("--p", `${((Number(range.value) - Number(range.min)) / (Number(range.max) - Number(range.min))) * 100}%`);
}
looks.forEach((button) => button.addEventListener("click", () => {
  const look = button.value as Look;
  // White on white would hide the spoken word.
  setStyle({ look, ...(look === "pop" && prefs.style.color === "#ffffff" && { color: "#ffd23f" }) });
}));
colors.forEach((button) => button.addEventListener("click", () => setStyle({ color: button.value })));
$<HTMLInputElement>("input", own).addEventListener("input", (event) => setStyle({ color: (event.target as HTMLInputElement).value }));
size.addEventListener("input", () => setStyle({ size: Number(size.value) }));
place.addEventListener("input", () => setStyle({ place: Number(place.value) }));
paintStyle();

/* ---------- saving ---------- */
const out = (): Out => (prefs.out === "video" && source && !source.video ? "txt" : prefs.out);
const outs = $("#outs").querySelectorAll<HTMLButtonElement>("button");
function paintOut(): void {
  outs.forEach((button) => button.setAttribute("aria-pressed", String(button.value === out())));
  $("#times-row").hidden = out() !== "txt";
  paintMain();
}
outs.forEach((button) => button.addEventListener("click", () => {
  prefs.out = button.value as Out;
  keep();
  paintOut();
}));
bindToggle("times", (on) => {
  prefs.times = on;
  keep();
})(prefs.times);
paintOut();

const title = (item: Item) => item.file.name.replace(/\.[^.]+$/, "") || "holi";
const written = ({ state: { cues, length } }: Item, kind: Out) =>
  new Blob([kind === "txt" ? toText(cues, prefs.times) : kind === "srt" ? toSrt(cues, SHAPES[length]) : toVtt(cues, SHAPES[length])], { type: kind === "vtt" ? "text/vtt" : "text/plain" });
const burner = thread<MediaAsk, MediaReply>(media, burned, (trouble) => burned({ trouble }));
function burned(reply: MediaReply): void {
  const item = burning;
  if (!item) return;
  if ("part" in reply) return progress(item, t("Creando video {0}%", Math.floor(reply.part * 100)), reply.part);
  if (!("video" in reply) && !("trouble" in reply)) return;
  burning = null;
  if ("video" in reply) {
    tell(item, t("Listo: {0}", bytes(Math.max(1e6, reply.video.size))));
    void saveFile(`${title(item)}-${t("subtitulado")}.${reply.ext}`, reply.video);
  } else tell(item, TROUBLE[reply.trouble], true);
  paint();
}
main.addEventListener("click", () => {
  if (step === "ready") {
    // The one on screen goes first.
    const all = pending();
    return transcribe(it && all.includes(it) ? [it, ...all.filter((item) => item !== it)] : all);
  }
  if (!it?.source || step !== "done" || burning === it) return;
  tell(it);
  const kind = out();
  if (kind === "video") {
    if (burning) return toast(t("Espera a que termine el otro video"));
    burning = it;
    player.pause();
    burner.ask({ kind: "burn", file: it.media, source: it.source, cues: state.cues, style: prefs.style, shape: SHAPES[state.length], font: new URL(font, location.href).href });
    progress(it, t("Creando video {0}%", 0), 0);
    return;
  }
  void saveFile(`${title(it)}.${kind}`, written(it, kind));
  toast(t("Descargado"));
});
$("#zip").addEventListener("click", () => {
  const kind = out();
  const names = new Set<string>();
  const files = done().map((item) => {
    // Two recordings may share a name.
    let name = title(item);
    for (let twin = 2; names.has(name); twin++) name = `${title(item)} (${twin})`;
    names.add(name);
    return { name: `${name}.${kind}`, blob: written(item, kind) };
  });
  void saveAll(files, `${t("transcripciones")}.zip`).then(() => toast(t("Descargado")));
});

// Last of all: a file or a task may be waiting from the home page.
takeFiles(open);
startWith((what) => {
  prefs.out = what === "text" ? "txt" : what === "srt" ? "srt" : "video";
  paintOut();
});
