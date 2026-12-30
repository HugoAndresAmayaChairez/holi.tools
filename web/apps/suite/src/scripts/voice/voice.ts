import font from "@fontsource-variable/onest/files/onest-latin-wght-normal.woff2?url";
import { t } from "../../lib/i18n";
import { saveFile } from "../../lib/files";
import { clock, type Source } from "../../lib/video/plan";
import { drawCaption, FONT, PLAIN, type Look, type Style } from "../../lib/voice/caption";
import { at as cueAt, grow, join, newId, reshape, rewrite, SHAPES, shift, split, textOf, toSrt, toText, toVtt, type Cue, type Length } from "../../lib/voice/cues";
import { SPOKEN, WEIGHS, type EngineId } from "../../lib/voice/engine";
import { hasModel } from "../../lib/voice/store";
import type { Ask, ForJob, Reply, VoiceTrouble } from "../../lib/voice/voice.worker";
import { takeFiles } from "../files";
import { startWith } from "../start";
import { $, bindSeg, bindToggle, el, History, line, store, toast, typing } from "../ui";

type Out = "video" | "txt" | "srt" | "vtt";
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
let step: Step = "start";
let file: File | null = null;
let source: Source | null = null;
/** Tells this file from another with the same name and size. */
let mark = "";
let worker: Worker | null = null;
let burning = false;
let state: State = { cues: [], length: prefs.length };
let here = false;
/** The finished text while another try is running: only a better one replaces it. */
let before: State | null = null;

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
type Saved = { sign: string; length: Length; cues: [start: number, end: number, words: [string, number, number][]][] };
const signOf = (one: File) => `${one.name}|${one.size}|${mark}`;
const round = (value: number) => Math.round(value * 1000) / 1000;
let later = 0;
let waiting: (() => void) | null = null;
let warned = false;
function saveNow(): void {
  clearTimeout(later);
  waiting?.();
  waiting = null;
}
function saveWork(): void {
  clearTimeout(later);
  if (!file) return;
  const sign = signOf(file);
  const { cues, length } = state;
  waiting = () => {
    const others = (store.read<Saved[]>(WORK) ?? []).filter((work) => work.sign !== sign);
    const mine: Saved = { sign, length, cues: cues.map((cue) => [round(cue.start), round(cue.end), cue.words.map((word) => [word.text, round(word.start), round(word.end)])]) };
    // Without room for all, the text being worked on matters most.
    for (let old = Math.min(5, others.length); old >= 0; old--) if (store.write(WORK, [mine, ...others.slice(0, old)])) return;
    if (!warned) toast(t("Este navegador no tiene espacio para guardar tus cambios. Descarga el texto antes de cerrar."));
    warned = true;
  };
  later = window.setTimeout(saveNow, 500);
}
addEventListener("pagehide", saveNow);
document.addEventListener("visibilitychange", () => document.hidden && saveNow());
function oldWork(one: File): State | null {
  try {
    const work = (store.read<Saved[]>(WORK) ?? []).find(({ sign }) => sign === signOf(one));
    if (!work?.cues.length) return null;
    return { length: work.length in SHAPES ? work.length : "normal", cues: work.cues.map(([start, end, words]) => ({ id: newId(), start, end, words: words.map(([text, from, to]) => ({ text, start: from, end: to })) })) };
  } catch {
    return null;
  }
}

/* ---------- state ---------- */
const history = new History(state, (value) => {
  state = value;
  draw();
  saveWork();
});
function put(change: Partial<State>, key = ""): void {
  // What is still arriving is not a text to correct yet.
  if (step !== "done") return;
  state = { ...state, ...change };
  history.put(state, key);
  draw();
  saveWork();
}
const swapCue = (id: number, ...fresh: Cue[]) => state.cues.flatMap((cue) => (cue.id === id ? fresh : [cue]));

function setStep(next: Step): void {
  step = next;
  app.dataset.step = next;
  $("#start").hidden = next !== "start";
  $("#watch").hidden = $("#script").hidden = next === "start";
  $("#stop").hidden = next !== "run";
  paintMain();
  list.querySelectorAll<HTMLElement>(".say").forEach((box) => editable(box));
}
const bytes = (value: number) => t("{0} MB", Math.round(value / 1e6));

async function paintEngine(): Promise<void> {
  const { engine } = prefs;
  here = await hasModel(engine === "fast" ? "whisper-base-1" : "whisper-small-1");
  if (engine !== prefs.engine) return;
  const what = engine === "fast" ? t("Buena para voces claras.") : t("Se equivoca menos, pero tarda más del doble.");
  $("#engine-note").textContent = here ? `${what} ${t("Ya está descargada.")}` : `${what} ${t("La primera vez descarga {0}.", bytes(WEIGHS[engine]))}`;
}
const label = (text: string) => ($("span", main).textContent = text);
function paintMain(): void {
  const working = step === "run" || burning;
  main.disabled = step === "start" || (step === "ready" && !source) || (step === "done" && !state.cues.length);
  $("#stop").hidden = !working && !(step === "ready" && state.cues.length);
  if (working) main.dataset.state = "run";
  else {
    delete main.dataset.state;
    main.style.removeProperty("--done");
    label(step !== "done" ? t("Transcribir") : out() === "video" ? t("Descargar video") : t("Descargar {0}", out().toUpperCase()));
  }
}
function tell(text = "", bad = false): void {
  sum.textContent = text;
  sum.classList.toggle("bad", bad);
}
const TROUBLE: Record<VoiceTrouble, string> = {
  open: t("No pudimos abrir ese archivo. Prueba con otro formato, como MP4 o MP3."),
  read: t("Este navegador no puede leer ese formato. Conviértelo a MP4 o MP3 e intenta de nuevo."),
  mute: t("Ese video no tiene sonido, así que no hay nada que transcribir."),
  model: t("No se pudo descargar la herramienta de voz. Revisa tu conexión e intenta de nuevo."),
  memory: t("No alcanzó la memoria. Cierra otras pestañas o usa la transcripción rápida."),
  codec: t("Este navegador no puede crear el video. Prueba con Chrome o Edge en una computadora."),
  write: t("Algo falló a la mitad. Intenta de nuevo."),
};

/* ---------- the engine, in its own thread ---------- */
function start(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../../lib/voice/voice.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<ForJob<Reply>>) => data.job === job && hear(data);
    worker.onerror = (event) => {
      event.preventDefault();
      drop();
      failed(/memory|allocat/i.test(event.message) ? "memory" : "write");
    };
  }
  return worker;
}
/** Answers to anything but the last request come too late to matter. */
let job = 0;
function drop(): void {
  job++;
  worker?.terminate();
  worker = null;
}
const ask = (what: Ask) => start().postMessage({ ...what, job: ++job } satisfies ForJob<Ask>);

let began = 0;
function hear(reply: Reply): void {
  if ("source" in reply) {
    source = reply.source;
    mark = reply.mark;
    app.toggleAttribute("data-sound", !source.video);
    if (source.video) $("#watch").style.setProperty("--ratio", String(source.video.width / source.video.height));
    if (prefs.out === "video" && !source.video) paintOut();
    const old = file && oldWork(file);
    if (old) {
      state = old;
      history.reset(state);
      setStep("done");
      draw();
      toast(t("Recuperamos el texto que ya tenías"));
    } else setStep("ready");
  } else if ("stage" in reply) {
    label(reply.stage === "model" ? t("Descargando…") : t("Abriendo…"));
    if (reply.stage === "model" && !here) empty(t("Descargamos la herramienta de voz a tu navegador. Solo pasa la primera vez."));
  } else if ("bytes" in reply) {
    main.style.setProperty("--done", String(reply.bytes / reply.total));
    label(here ? t("Abriendo…") : t("Descargando {0} de {1}", Math.round(reply.bytes / 1e6), bytes(reply.total)));
  } else if ("words" in reply) {
    if (!began) began = performance.now();
    const part = Math.min(1, reply.heard / source!.duration);
    main.style.setProperty("--done", String(part));
    label(t("Transcribiendo {0}%", Math.floor(part * 100)));
    state = { ...state, cues: grow(state.cues, reply.words, SHAPES[state.length]) };
    draw();
    list.scrollTop = list.scrollHeight;
    pace(reply.heard);
  } else if ("part" in reply) {
    main.style.setProperty("--done", String(reply.part));
    label(t("Creando video {0}%", Math.floor(reply.part * 100)));
  } else if ("video" in reply) {
    burning = false;
    paintMain();
    tell(t("Listo: {0}", bytes(Math.max(1e6, reply.video.size))));
    void saveFile(`${title()}-${t("subtitulado")}.${reply.ext}`, reply.video);
  } else if ("done" in reply) finish();
  else failed(reply.trouble);
}
/** Says how long is left once two pieces have shown the pace. */
let first = 0;
function pace(heard: number): void {
  if (!first) {
    first = heard;
    return;
  }
  const speed = (heard - first) / ((performance.now() - began) / 1000);
  const left = (source!.duration - heard) / speed;
  if (heard > first && left > 5) tell(left < 90 ? t("Falta menos de {0} minutos", Math.max(2, Math.ceil(left / 60))) : t("Faltan unos {0} minutos", Math.ceil(left / 60)));
}
function finish(): void {
  tell();
  if (!state.cues.length) {
    if (before) {
      restore();
      return tell(t("Esta vez no escuchamos voces, así que conservamos tu texto."), true);
    }
    empty(t("No escuchamos voces en este archivo. Si las hay, prueba con la transcripción precisa."));
    return setStep("ready");
  }
  before = null;
  history.reset(state);
  setStep("done");
  draw();
  saveWork();
  list.scrollTop = 0;
}
/** Back to the text there was before this try. */
function restore(): void {
  state = before!;
  before = null;
  history.reset(state);
  tell();
  setStep("done");
  draw();
}
function failed(trouble: VoiceTrouble): void {
  if (burning) {
    burning = false;
    paintMain();
  } else if (!source) {
    file = null;
    setStep("start");
    toast(TROUBLE[trouble]);
    return;
  } else if (before) restore();
  else if (state.cues.length) finish();
  else setStep("ready");
  tell(TROUBLE[trouble], true);
}
function empty(text: string): void {
  $("#empty-text").textContent = text;
  $("#empty").hidden = !text;
}

function transcribe(): void {
  if (!file || !source) return;
  began = first = 0;
  if (state.cues.length) before = state;
  state = { cues: [], length: before?.length ?? prefs.length };
  history.reset(state);
  tell();
  empty(t("El texto aparecerá aquí conforme escuchamos tu archivo."));
  setStep("run");
  label(t("Abriendo…"));
  draw();
  ask({ kind: "listen", file, engine: prefs.engine, lang: prefs.lang, duration: source.duration });
}
$("#stop").addEventListener("click", () => {
  if (step === "ready") {
    tell();
    return setStep("done");
  }
  // Ending the thread is the only sure way to stop a model halfway.
  drop();
  if (burning) {
    burning = false;
    paintMain();
    tell();
    return;
  }
  void paintEngine();
  // A second try that is cancelled must not cost the first text.
  if (before) restore();
  else if (state.cues.length) {
    finish();
    toast(t("Nos quedamos con lo que ya estaba"));
  } else {
    setStep("ready");
    tell();
    empty(t("Elige el idioma y toca Transcribir."));
  }
});
$("#again").addEventListener("click", () => {
  if (burning) return;
  setStep("ready");
  tell(t("El texto de ahora se reemplaza al terminar."));
  void paintEngine();
});

/* ---------- opening ---------- */
let url = "";
function open(files: File[]): void {
  if (step === "run" || burning) return toast(t("Espera a que termine o toca Cancelar"));
  saveNow();
  before = null;
  mark = "";
  file = files[0];
  if (files.length > 1) toast(t("Abrimos solo el primero"));
  source = null;
  URL.revokeObjectURL(url);
  player.src = url = URL.createObjectURL(file);
  $("#file-name").textContent = $("#only").textContent = file.name;
  state = { cues: [], length: prefs.length };
  history.reset(state);
  tell();
  empty(t("Elige el idioma y toca Transcribir."));
  setStep("ready");
  draw();
  ask({ kind: "look", file });
}
addEventListener("beforeunload", (event) => {
  if (step === "run" || burning) event.preventDefault();
});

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
    if (!textOf(cue)) remove(id);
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
    el("button", { type: "button", class: "x", "aria-label": t("Quitar este subtítulo"), title: t("Quitar este subtítulo"), onclick: () => remove(id) }, line("M6 6l12 12M18 6 6 18", 18)),
    el("div", { class: "when" }, time("start"), t("a"), time("end")),
  );
  editable(box);
  return row;
}
function remove(id: number): void {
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
  if (cues.length) empty("");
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
  if (!source?.video) return;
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
  if (burning) return;
  prefs.out = button.value as Out;
  keep();
  paintOut();
}));
bindToggle("times", (on) => {
  prefs.times = on;
  keep();
})(prefs.times);
paintOut();

const title = () => file!.name.replace(/\.[^.]+$/, "") || "holi";
main.addEventListener("click", () => {
  if (step === "ready") return transcribe();
  if (step !== "done" || burning || !file || !source) return;
  tell();
  const { cues } = state;
  const shape = SHAPES[state.length];
  const kind = out();
  if (kind === "video") {
    burning = true;
    paintMain();
    label(t("Creando video {0}%", 0));
    player.pause();
    ask({ kind: "burn", file, source, cues, style: prefs.style, shape, font: new URL(font, location.href).href });
    return;
  }
  const text = kind === "txt" ? toText(cues, prefs.times) : kind === "srt" ? toSrt(cues, shape) : toVtt(cues, shape);
  void saveFile(`${title()}.${kind}`, new Blob([text], { type: kind === "vtt" ? "text/vtt" : "text/plain" }));
  toast(t("Descargado"));
});

// Last of all: a file or a task may be waiting from the home page.
takeFiles(open);
startWith((what) => {
  prefs.out = what === "text" ? "txt" : what === "srt" ? "srt" : "video";
  paintOut();
});
