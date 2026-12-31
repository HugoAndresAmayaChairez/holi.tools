import { t } from "../../lib/i18n";
import { fileName, saveFile } from "../../lib/files";
import type { Book, OpenError } from "../../lib/speak/open";
import { guess, pieces, type Piece, type Spoken } from "../../lib/speak/pieces";
import type { Format, SaveAsk, SaveReply } from "../../lib/speak/save.worker";
import type { Ask, Reply, Trouble } from "../../lib/speak/speak.worker";
import { MODEL, PACE, RATE, VOICES, WEIGHS } from "../../lib/speak/voices";
import { hasModel } from "../../lib/voice/store";
import { takeFiles } from "../files";
import { startWith } from "../start";
import { $, bindSeg, el, store, toast, typing } from "../ui";

interface Prefs {
  voice: string;
  /** The accent for Spanish is kept while an English text is read. */
  accent: "es-419" | "es-ES";
  speed: number;
  format: Format;
}
interface Sound {
  blob: Blob;
  seconds: number;
}
const KEY = "holi.speak";
/** Seconds ready ahead of the voice. More would only spend battery. */
const AHEAD = 45;
const FORMATS: Format[] = ["mp3", "m4a", "wav"];

const app = $(".speak");
const text = $<HTMLTextAreaElement>("#text");
const reader = $("#reader");
const playButton = $<HTMLButtonElement>("#play");
const seek = $<HTMLInputElement>("#seek");
const main = $<HTMLButtonElement>("#main");
const langBox = $<HTMLSelectElement>("#lang");
const speedBox = $<HTMLInputElement>("#speed");
const sum = $("#sum");
const player = new Audio();
const sample = new Audio();

const saved = store.read<Partial<Prefs>>(KEY) ?? {};
const prefs: Prefs = {
  voice: VOICES.some(({ id }) => id === saved.voice) ? saved.voice! : VOICES[0].id,
  accent: saved.accent === "es-ES" ? "es-ES" : "es-419",
  speed: typeof saved.speed === "number" && saved.speed >= 0.7 && saved.speed <= 1.8 ? saved.speed : 1,
  format: FORMATS.includes(saved.format!) ? saved.format! : "mp3",
};
const keep = () => store.write(KEY, prefs);

let lang: Spoken = document.documentElement.lang === "en" ? "en" : prefs.accent;
/** Whoever chooses a language knows better than the guess. */
let chosen = false;
let plan: Piece[] = [];
let marks: HTMLElement[] = [];
/** The sentence in turn. */
let turn = 0;
/** The person wants to hear it, even if the sound is still on its way. */
let on = false;
let saving = false;
let writing = false;
let began = { at: 0, letters: 0 };
let here = false;
let said = "";
let bad = false;
let title = "";
let book: Book | null = null;

/* ---------- sounds ---------- */
const sounds = new Map<string, Sound>();
const keyOf = (piece: Piece) => [prefs.voice, lang, prefs.speed, piece.rest, piece.say].join("|");
const soundOf = (at: number): Sound | undefined => plan[at] && sounds.get(keyOf(plan[at]));
/** Seconds of one sentence: the real ones or, before there is sound, by its letters. */
const lasts = (at: number) => soundOf(at)?.seconds ?? plan[at].say.length / PACE / prefs.speed + plan[at].rest;
const total = () => plan.reduce((all, _, at) => all + lasts(at), 0);

let worker: Worker | null = null;
/** What the voice is saying now; one at a time, so the order can change at any moment. */
let busy = "";
function wanted(): Piece | undefined {
  if (on) {
    for (let at = turn, ahead = 0; at < plan.length && ahead < AHEAD; ahead += lasts(at++)) if (!soundOf(at)) return plan[at];
  }
  return saving ? plan.find((piece) => !sounds.has(keyOf(piece))) : undefined;
}
function pump(): void {
  if (busy) return;
  const piece = wanted();
  if (!piece) return;
  if (!worker) {
    worker = new Worker(new URL("../../lib/speak/speak.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => heard(data);
    worker.onerror = (event) => {
      event.preventDefault();
      fell(/memory|allocat/i.test(event.message) ? "memory" : "write");
    };
  }
  busy = keyOf(piece);
  worker.postMessage({ key: busy, text: piece.say, lang: lang === "en" ? "en" : "es", voice: prefs.voice, speed: prefs.speed, rest: piece.rest } satisfies Ask);
}
function heard(reply: Reply): void {
  if ("bytes" in reply) {
    if (reply.bytes >= reply.total || here) return tell(t("Preparando las voces…"));
    return tell(t("Descargando las voces: {0} de {1} MB. Solo pasa la primera vez.", Math.round(reply.bytes / 1e6), Math.round(reply.total / 1e6)));
  }
  if ("ready" in reply) {
    here = true;
    began = { at: performance.now(), letters: 0 };
    return tell();
  }
  if ("trouble" in reply) return fell(reply.trouble);
  busy = "";
  sounds.set(reply.key, { blob: reply.sound, seconds: reply.seconds });
  began.letters += plan.find((piece) => keyOf(piece) === reply.key)?.say.length ?? 0;
  if (on && !player.src) start(turn);
  if (saving && !wanted()) finish();
  pump();
  paint();
}
const TROUBLE: Record<Trouble, string> = {
  model: t("No se pudieron descargar las voces. Revisa tu conexión e intenta de nuevo."),
  memory: t("No alcanzó la memoria. Cierra otras pestañas e intenta de nuevo."),
  write: t("Algo falló a la mitad. Intenta de nuevo."),
};
function fell(trouble: Trouble): void {
  worker?.terminate();
  worker = null;
  busy = "";
  saving = false;
  pause();
  tell(TROUBLE[trouble], true);
  paint();
}
/** After a change of voice, language or speed: the same place, said in the new way. */
function renew(): void {
  keep();
  if (!plan.length) return paint();
  // An hour of the old voice is not worth its space.
  if ([...sounds.values()].reduce((all, { seconds }) => all + seconds, 0) > 1800) {
    const now = new Set(plan.map(keyOf));
    for (const key of sounds.keys()) if (!now.has(key)) sounds.delete(key);
  }
  if (saving) began = { at: performance.now(), letters: 0 };
  drop();
  if (on) start(turn);
  pump();
  paint();
}

/* ---------- listening ---------- */
function drop(): void {
  player.pause();
  if (player.src) URL.revokeObjectURL(player.src);
  player.removeAttribute("src");
}
/** Goes to a sentence and, if its sound is not ready, waits for it. */
function start(at: number, from = 0): void {
  drop();
  turn = Math.max(0, Math.min(at, plan.length - 1));
  const sound = soundOf(turn);
  if (sound) {
    player.src = URL.createObjectURL(sound.blob);
    player.currentTime = Math.min(from, sound.seconds - 0.05);
    if (on)
      player.play().catch((error: Error) => {
        // The browser wants a new touch before it plays.
        if (error.name === "NotAllowedError") pause();
      });
  }
  mark();
  pump();
  paint();
}
function pause(): void {
  on = false;
  player.pause();
  paint();
}
/** From the text to its sentences. False when there is nothing to say. */
function prepare(): boolean {
  if (app.dataset.mode === "read") return true;
  plan = pieces(text.value, lang);
  if (!plan.length) {
    toast(t("No hay nada que leer en ese texto."));
    return false;
  }
  let at = 0;
  marks = [];
  const parts: (string | HTMLElement)[] = [];
  for (const [index, piece] of plan.entries()) {
    const span = el("span", {}, text.value.slice(piece.from, piece.to));
    span.dataset.at = String(index);
    marks.push(span);
    parts.push(text.value.slice(at, piece.from), span);
    at = piece.to;
  }
  reader.replaceChildren(...parts, text.value.slice(at));
  mode("read");
  if (turn >= plan.length) turn = 0;
  return true;
}
function mode(next: "write" | "read"): void {
  app.dataset.mode = next;
  text.hidden = next === "read";
  reader.hidden = next === "write";
  $("#edit").hidden = next === "write";
}
function toggle(): void {
  sample.pause();
  if (on) return pause();
  if (!prepare()) return;
  on = true;
  if (player.src && !player.ended) {
    void player.play().catch(() => pause());
    pump();
    paint();
  } else start(turn);
}
player.addEventListener("ended", () => {
  if (turn + 1 < plan.length) return start(turn + 1);
  on = false;
  start(0);
});
player.addEventListener("timeupdate", () => paintTime());
// Headphones and the lock screen can pause it too.
player.addEventListener("pause", () => {
  if (on && player.src && !player.ended) pause();
});
if ("mediaSession" in navigator) {
  const act = (name: MediaSessionAction, run: () => void) => {
    try {
      navigator.mediaSession.setActionHandler(name, run);
    } catch {
      // Older browsers do not know every button.
    }
  };
  act("play", () => !on && toggle());
  act("pause", pause);
  act("previoustrack", () => start(turn - 1));
  act("nexttrack", () => start(turn + 1));
}
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function mark(): void {
  reader.querySelector(".on")?.classList.remove("on");
  const span = marks[turn];
  if (!span) return;
  span.classList.add("on");
  const [box, line] = [reader.getBoundingClientRect(), span.getBoundingClientRect()];
  if (line.top < box.top + 40 || line.bottom > box.bottom - 60)
    reader.scrollTo({ top: reader.scrollTop + line.top - box.top - box.height * 0.3, behavior: calm.matches ? "auto" : "smooth" });
}
reader.addEventListener("click", (event) => {
  // Selecting words to copy them is not asking to hear them.
  if (!getSelection()?.isCollapsed) return;
  const at = (event.target as HTMLElement).dataset.at;
  if (at === undefined) return;
  on = true;
  start(Number(at));
});
addEventListener("keydown", (event) => {
  if (event.key !== " " || app.dataset.mode !== "read" || typing(event.target) || (event.target as HTMLElement).closest("button, select, a")) return;
  event.preventDefault();
  toggle();
});
playButton.addEventListener("click", toggle);
$("#before").addEventListener("click", () => start(player.currentTime > 2 ? turn : turn - 1));
$("#after").addEventListener("click", () => start(turn + 1));
seek.addEventListener("input", () => {
  let left = Number(seek.value) * total();
  let at = 0;
  while (at < plan.length - 1 && left > lasts(at)) left -= lasts(at++);
  start(at, left);
});

/* ---------- screen ---------- */
function tell(words = "", wrong = false): void {
  said = words;
  bad = wrong;
  paintSum();
}
const clock = (seconds: number) => {
  const whole = Math.floor(seconds);
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3600);
  return `${hours ? `${hours}:${two(Math.floor(whole / 60) % 60)}` : Math.floor(whole / 60)}:${two(whole % 60)}`;
};
const minutes = (seconds: number) => (seconds < 60 ? `${Math.max(1, Math.round(seconds))} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${(seconds / 3600).toFixed(1)} h`);
function paintSum(): void {
  sum.classList.toggle("bad", bad);
  if (said) return void (sum.textContent = said);
  if (saving && here) {
    const spent = (performance.now() - began.at) / 1000;
    const left = plan.reduce((all, piece) => all + (sounds.has(keyOf(piece)) ? 0 : piece.say.length), 0);
    const wait = began.letters > 300 ? (left * spent) / began.letters / 60 : 0;
    sum.textContent = wait >= 1.5 ? t("Quedan unos {0} min.", Math.round(wait)) : "";
    return;
  }
  const letters = text.value.trim().length;
  const about = plan.length && app.dataset.mode === "read" ? total() : letters / PACE / prefs.speed;
  sum.textContent = letters ? `${t("Unos {0} de audio.", minutes(about))} ${here ? "" : t("La primera vez descarga las voces: {0} MB.", Math.round(WEIGHS / 1e6))}`.trim() : "";
}
function paintTime(): void {
  const reading = app.dataset.mode === "read";
  const all = reading ? total() : 0;
  let now = 0;
  for (let at = 0; reading && at < turn; at++) now += lasts(at);
  now += player.src ? player.currentTime : 0;
  const part = all ? Math.min(1, now / all) : 0;
  if (document.activeElement !== seek || on) seek.value = String(part);
  seek.style.setProperty("--p", `${part * 100}%`);
  seek.setAttribute("aria-valuetext", clock(now));
  $("#now").textContent = reading ? `${clock(now)} / ${clock(all)}` : "";
}
function paint(): void {
  const reading = app.dataset.mode === "read";
  const some = !!text.value.trim();
  playButton.disabled = !some;
  playButton.toggleAttribute("data-on", on);
  playButton.toggleAttribute("data-wait", on && !player.src);
  playButton.setAttribute("aria-label", on ? t("Pausar") : t("Escuchar"));
  seek.disabled = !reading;
  $<HTMLButtonElement>("#before").disabled = !reading || (turn === 0 && !player.src);
  $<HTMLButtonElement>("#after").disabled = !reading || turn >= plan.length - 1;
  $<HTMLButtonElement>("#edit").disabled = saving;
  $("#stop").hidden = !saving;
  main.disabled = !some;
  const label = $("span", main);
  if (saving) {
    const done = plan.reduce((sofar, piece) => sofar + (sounds.has(keyOf(piece)) ? piece.say.length : 0), 0) / plan.reduce((all, piece) => all + piece.say.length, 0);
    main.dataset.state = "run";
    main.style.setProperty("--done", String(done));
    label.textContent = t("Creando audio {0}%", Math.min(99, Math.floor(done * 100)));
  } else {
    delete main.dataset.state;
    main.style.removeProperty("--done");
    label.textContent = t("Descargar {0}", prefs.format.toUpperCase());
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>("#voices .tile")) button.setAttribute("aria-pressed", String(button.value === prefs.voice));
  langBox.value = lang;
  speedBox.value = String(prefs.speed);
  speedBox.style.setProperty("--p", `${((prefs.speed - 0.7) / 1.1) * 100}%`);
  $("#speed-now").textContent = `${prefs.speed}×`;
  paintSum();
  paintTime();
}

/* ---------- the text ---------- */
function edit(): void {
  pause();
  drop();
  const place = plan[turn]?.from ?? 0;
  mode("write");
  const part = reader.scrollTop / Math.max(1, reader.scrollHeight);
  text.focus({ preventScroll: true });
  text.setSelectionRange(place, place);
  if (part) text.scrollTop = part * text.scrollHeight;
  paint();
}
$("#edit").addEventListener("click", edit);
function look(): void {
  if (chosen) return;
  const found = guess(text.value);
  if (found) lang = found === "en" ? "en" : prefs.accent;
}
text.addEventListener("input", () => {
  turn = 0;
  if (!text.value.trim()) forget();
  tell();
  look();
  paint();
});
function forget(): void {
  book = null;
  title = "";
  chosen = false;
  $("#name").textContent = t("Tu texto");
  $("#range").hidden = true;
}
/** The text as it came from the file, before any change by hand. */
let given = "";
/** A new text takes the place of the old one, which can come back. */
function put(words: string): void {
  const before = given;
  const old = { words: text.value, title };
  pause();
  drop();
  saving = false;
  turn = 0;
  mode("write");
  text.value = given = words;
  text.scrollTop = 0;
  look();
  tell();
  paint();
  if (old.words.trim() && old.words !== words && old.words !== before)
    toast(t("Cambiamos el texto por el de tu archivo"), { name: t("Deshacer"), run() {
      forget();
      title = old.title;
      put(old.words);
    } });
}
const OPEN: Record<OpenError["trouble"], string> = {
  kind: t("Ese tipo de archivo no se puede leer. Abre un PDF, un Word (.docx) o un TXT."),
  broken: t("No pudimos abrir ese archivo. Puede estar dañado."),
  locked: t("Ese PDF tiene contraseña. Quítasela primero en Holi PDF."),
  scan: t("Esas páginas son fotos, no texto. Saca el texto con Holi Scan y pégalo aquí."),
  empty: t("Ese archivo no tiene texto."),
};
const troubleOf = (error: unknown) => {
  const { trouble } = error as Partial<OpenError>;
  if (!trouble) console.error(error);
  return OPEN[trouble ?? "broken"];
};
const wait = (words: string) => {
  $("#wait").textContent = words;
  $("#wait").hidden = !words;
};
/** Only the last file asked for matters. */
let asked = 0;
async function open([file]: File[]): Promise<void> {
  const ticket = ++asked;
  wait(t("Leyendo el archivo… {0}%", 0));
  try {
    const next = await (await import("../../lib/speak/open")).openBook(file);
    const words = await next.read(1, next.pages, (part) => ticket === asked && wait(t("Leyendo el archivo… {0}%", Math.floor(part * 100))));
    if (ticket !== asked) return;
    chosen = false;
    put(words);
    book = next;
    title = file.name.replace(/\.[^.]+$/, "");
    $("#name").textContent = file.name;
    $("#range").hidden = next.pages < 2;
    first.value = "1";
    first.max = last.max = last.value = String(next.pages);
    $("#pages").textContent = t("de {0}", next.pages);
  } catch (error) {
    if (ticket === asked) tell(troubleOf(error), true);
  }
  if (ticket === asked) wait("");
}
const first = $<HTMLInputElement>("#first");
const last = $<HTMLInputElement>("#last");
$("#range").addEventListener("submit", (event) => event.preventDefault());
$("#range").addEventListener("change", async () => {
  if (!book) return;
  const inside = (value: string, other: number) => Math.max(1, Math.min(book!.pages, Math.round(Number(value)) || other));
  const from = inside(first.value, 1);
  const to = Math.max(from, inside(last.value, book.pages));
  first.value = String(from);
  last.value = String(to);
  const ticket = ++asked;
  try {
    const words = await book.read(from, to, () => undefined);
    if (ticket === asked) put(words);
  } catch (error) {
    if (ticket === asked) tell(troubleOf(error), true);
  }
});

/* ---------- settings ---------- */
$("#voices").addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest("button");
  if (!button) return;
  if (button.classList.contains("hear")) {
    pause();
    sample.src = `/voices/${lang}/${button.value}.mp3`;
    sample.currentTime = 0;
    sample.play().catch((error: Error) => error.name !== "AbortError" && toast(t("No se pudo reproducir la muestra.")));
    return;
  }
  if (prefs.voice === button.value) return;
  prefs.voice = button.value;
  renew();
});
langBox.addEventListener("change", () => {
  chosen = true;
  lang = langBox.value as Spoken;
  if (lang !== "en") prefs.accent = lang;
  // The same sentences, but written for another way of saying them.
  if (app.dataset.mode === "read") plan = pieces(text.value, lang);
  renew();
});
let later = 0;
speedBox.addEventListener("input", () => {
  prefs.speed = Math.round(Number(speedBox.value) * 100) / 100;
  paint();
  clearTimeout(later);
  // Every value on the way would start a sentence that nobody will hear.
  later = window.setTimeout(renew, 350);
});
const format = bindSeg("format", (value) => {
  prefs.format = value as Format;
  keep();
  tell();
  paint();
});
format.set(prefs.format);

/* ---------- saving ---------- */
main.addEventListener("click", () => {
  if (saving || writing || !prepare()) return;
  tell();
  saving = true;
  began = { at: performance.now(), letters: 0 };
  if (wanted()) pump();
  else finish();
  paint();
});
$("#stop").addEventListener("click", () => {
  saving = false;
  tell();
  paint();
});
function finish(): void {
  if (writing || !saving) return;
  const all = plan.map((piece) => sounds.get(keyOf(piece))!);
  const seconds = total();
  const kind = prefs.format;
  const name = title || text.value.replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).slice(0, 6).join(" ");
  const maker = new Worker(new URL("../../lib/speak/save.worker.ts", import.meta.url), { type: "module" });
  writing = true;
  const end = (words: string, wrong = false) => {
    maker.terminate();
    writing = saving = false;
    tell(words, wrong);
    paint();
  };
  maker.onmessage = ({ data }: MessageEvent<SaveReply>) => {
    if ("part" in data) return void (!saving && end(""));
    if ("trouble" in data) return end(t("No se pudo crear el audio en ese formato. Prueba con WAV."), true);
    if (!saving) return end("");
    end(t("Listo: {0} de audio.", clock(seconds)));
    void saveFile(`${fileName(name, "audio")}.${kind}`, data.file);
  };
  maker.onerror = (event) => {
    event.preventDefault();
    end(t("No se pudo crear el audio en ese formato. Prueba con WAV."), true);
  };
  maker.postMessage({ sounds: all.map(({ blob }) => blob), format: kind, title: name, rate: RATE } satisfies SaveAsk);
}
addEventListener("beforeunload", (event) => {
  if (saving) event.preventDefault();
});

// A browser that refills the box after a reload.
look();
paint();
void hasModel(MODEL).then((got) => {
  here = got;
  paint();
});
takeFiles((files) => void open(files));
startWith((what) => what === "file" && !text.value && $("#file").focus());
