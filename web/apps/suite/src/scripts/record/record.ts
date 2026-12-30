import { LOCALE, t } from "../../lib/i18n";
import { fileName, saveFile } from "../../lib/files";
import { bytes } from "../../lib/image/plan";
import { ask, Failed } from "../../lib/record/ask";
import { AUDIO_RATE, bubble, clock, cut, fitSize, isAudio, kept, length, newEdit, pauses, playable, restore, trim, untouched, videoRate, type Edit, type Range } from "../../lib/record/edit";
import { claim, dropChunks, dropFile, get, held, hold, list, partFile, put, read, remove, sweep, type Take } from "../../lib/record/takes";
import { $, bindSeg, bindToggle, el, History, line, toast } from "../ui";
import { prepare, recording, rest, toSetup } from "./shoot";

const STEP = 0.05;
const app = $("#app");
const film = $("#film");
const main = $<HTMLVideoElement>("#main");
const second = $<HTMLVideoElement>("#second");
const over = $("#over");
const strip = $("#line");
const scroll = $("#scroll");
const track = $<HTMLCanvasElement>("#track");
const exporter = $<HTMLButtonElement>("#export");
const wait = $("#wait");

let takes: Take[] = [];
/** The open recording and what we know about it. */
let take: Take | null = null;
let edit: Edit = newEdit("screen", 1);
let blobs: { screen: Blob | null; self: Blob | null } = { screen: null, self: null };
let size: [number, number] = [0, 0];
let peaks = { voice: new Float32Array(), sound: new Float32Array() };
let thumbs: ImageBitmap[] = [];
let looked = false;
let picked: Range | null = null;
let zoom = 1;
let looking = new AbortController();
let exporting: AbortController | null = null;
let saving = 0;
/** Lets other tabs open this recording again. */
let unlock: (() => void) | null = null;
/** Goes up with every change of place, so a slow opening does not win over a later one. */
let turn = 0;
const elsewhere = () => toast(t("Esta grabación está abierta en otra pestaña. Ciérrala ahí primero."));

const history = new History<Edit>(edit, (value) => {
  edit = value;
  keep();
  drawEdit();
});
function change(next: Partial<Edit>, name = "") {
  edit = { ...edit, ...next };
  history.put(edit, name);
  keep();
  drawEdit();
}
/** Remember the edit with its recording. */
function keep() {
  if (!take) return;
  take.edit = edit;
  const now = take;
  clearTimeout(saving);
  saving = window.setTimeout(() => void put(now).catch(() => {}), 400);
}

/* ---------- list ---------- */
const MODE_ICON = { screen: "M3 5h18v12H3zM9 21h6", both: "M3 5h18v12H3zM9 21h6", camera: "M3 7h12v10H3zM15 11l6-3.5v9L15 13", voice: "M5 10v4M9 7v10M13 4v16M17 8v8M21 11v2" };
function drawList() {
  $("#count").textContent = takes.length ? String(takes.length) : "";
  $("#none").hidden = takes.length > 0;
  $("#list").replaceChildren(
    ...takes.map((one) =>
      el(
        "div",
        { class: `ph${one === take ? " on" : ""}` },
        el(
          "button",
          { type: "button", "aria-pressed": String(one === take), onclick: () => void openTake(one) },
          one.picture ? el("img", { src: one.picture, alt: "" }) : el("span", { class: "blank" }, line(MODE_ICON[one.mode], 24)),
          el("span", { style: "min-width:0" }, el("b", {}, one.name), el("small", {}, `${clock(one.seconds)} · ${bytes(one.bytes)}`)),
        ),
        el("button", { type: "button", class: "x", "aria-label": t("Borrar {0}", one.name), title: t("Borrar {0}", one.name), onclick: () => void erase(one) }, line("M6 6l12 12M18 6 6 18", 18)),
      ),
    ),
  );
}
/** The files go away when the chance to undo has passed. */
async function erase(one: Take) {
  if (recording()) return;
  const was = take === one;
  if (was) close();
  const release = await claim(one.id);
  if (!release) return elsewhere();
  const at = takes.indexOf(one);
  if (at < 0) return release();
  takes = takes.filter((other) => other !== one);
  if (was) toSetup();
  drawList();
  let back = false;
  const go = () => {
    removeEventListener("pagehide", go);
    if (!back) void remove(one).catch((error) => console.error(error)).finally(release);
  };
  setTimeout(go, 7200);
  addEventListener("pagehide", go);
  toast(t("Grabación borrada"), {
    name: t("Deshacer"),
    run: () => {
      back = true;
      release();
      takes.splice(at, 0, one);
      drawList();
      if (was) void openTake(one);
    },
  });
}

/* ---------- open and close ---------- */
function close() {
  stopPlaying();
  looking.abort();
  exporting?.abort();
  for (const video of [main, second]) {
    if (video.src) URL.revokeObjectURL(video.src);
    video.removeAttribute("src");
    video.load();
  }
  clearTimeout(saving);
  const release = unlock;
  unlock = null;
  if (take?.edit) void put(take).catch(() => {}).finally(() => release?.());
  else release?.();
  take = null;
  picked = null;
  blobs = { screen: null, self: null };
  history.reset(edit);
}
/** Turn the pieces written while recording into one file that can be searched. */
async function settle(one: Take, signal: AbortSignal) {
  for (const { part } of one.parts) {
    if (one.ready.includes(part)) continue;
    const raw = await read(one, part);
    if (!raw) continue;
    try {
      await ask({ do: "tidy", blob: raw, name: partFile(one.id, part) }, undefined, signal);
      // Only a file on disk replaces the pieces.
      const check = await read({ ...one, ready: [part] }, part);
      const stored = await (await navigator.storage.getDirectory()).getDirectoryHandle("holi-record").then((dir) => dir.getFileHandle(partFile(one.id, part))).then((file) => file.getFile());
      if (!check || check.size !== stored.size || !stored.size) throw new Error("Not stored");
      one.ready = [...one.ready, part];
      await put(one);
      await dropChunks(one.id, part);
    } catch (error) {
      if (signal.aborted) throw error;
      // The pieces still play; they are only slower to search.
      console.warn(error);
      if (!one.ready.includes(part)) await dropFile(partFile(one.id, part));
    }
  }
}
async function openTake(one: Take, made = false) {
  if (recording() || take === one) return;
  const mine = ++turn;
  const release = await claim(one.id);
  if (!release) return elsewhere();
  if (!made) {
    // Another tab may have edited, tidied or deleted it since this list was drawn.
    const now = await get(one.id).catch(() => one);
    const at = takes.indexOf(one);
    if (!now || at < 0) {
      release();
      takes = takes.filter((other) => other !== one);
      drawList();
      return toast(t("Esta grabación ya no existe."));
    }
    takes[at] = one = now;
  }
  if (mine !== turn || recording()) return release();
  rest();
  close();
  unlock = release;
  take = one;
  looking = new AbortController();
  const { signal } = looking;
  app.dataset.at = "edit";
  edit = one.edit ?? newEdit(one.mode, one.seconds);
  history.reset(edit);
  size = [0, 0];
  peaks = { voice: new Float32Array(Math.ceil(one.seconds / STEP)), sound: new Float32Array(Math.ceil(one.seconds / STEP)) };
  thumbs = [];
  looked = false;
  zoom = 1;
  $<HTMLInputElement>("#name").value = one.name;
  film.style.setProperty("--r", "1.7778");
  film.classList.toggle("heard", one.mode === "voice");
  drawList();
  drawEdit();
  say(t("Preparando la grabación…"));
  try {
    await settle(one, signal);
    const [screen, self] = [await read(one, "screen"), await read(one, "self")];
    if (signal.aborted) return;
    if (!screen && !self) {
      say(t("Esta grabación quedó vacía. Puedes borrarla."));
      return;
    }
    blobs = { screen, self };
    main.src = URL.createObjectURL((screen ?? self)!);
    if (screen && self) second.src = URL.createObjectURL(self);
    seek(edit.from);
    say("");
    drawEdit();
    await ask({ do: "look", screen, self, seconds: one.seconds, step: STEP }, (note) => {
      if (note.is === "size") {
        size = [note.width, note.height];
        film.style.setProperty("--r", String(note.width / note.height));
        drawEdit();
      } else if (note.is === "thumb") {
        thumbs[note.at] = note.picture;
        if (!one.picture) snap(one, note.picture);
        drawTrack();
      } else if (note.is === "peaks") {
        peaks[note.voice ? "voice" : "sound"].set(note.loud, note.from);
        drawTrack();
      }
    }, signal);
    looked = true;
    if (!size[0] && one.mode !== "voice") say(t("Esta grabación quedó vacía. Puedes borrarla."));
    drawEdit();
  } catch (error) {
    if (signal.aborted) return;
    console.error(error);
    say(size[0] || one.mode === "voice" ? "" : t("Esta grabación quedó vacía. Puedes borrarla."));
    looked = true;
    drawEdit();
  }
}
function say(text: string) {
  wait.hidden = !text;
  wait.textContent = text;
}
function snap(one: Take, picture: ImageBitmap) {
  const canvas = el("canvas", { width: 96, height: 96 });
  const side = Math.min(picture.width, picture.height);
  canvas.getContext("2d")!.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 96, 96);
  one.picture = canvas.toDataURL("image/jpeg", 0.7);
  void put(one).catch(() => {});
  drawList();
}

/* ---------- playing ---------- */
let audio: { context: AudioContext; main: GainNode; second: GainNode } | null = null;
let playing = false;
let place = 0;
function volumes() {
  if (!audio) return;
  const both = !!blobs.screen;
  audio.main.gain.value = both ? edit.sound : edit.voice;
  audio.second.gain.value = edit.voice;
}
/** Through the audio engine, because a video element cannot go louder than 100 %. */
function wire() {
  if (audio) return void audio.context.resume();
  const context = new AudioContext();
  const add = (video: HTMLVideoElement) => {
    const gain = context.createGain();
    context.createMediaElementSource(video).connect(gain).connect(context.destination);
    return gain;
  };
  audio = { context, main: add(main), second: add(second) };
}
function seek(at: number) {
  if (!take) return;
  place = Math.min(Math.max(0, at), take.seconds);
  main.currentTime = place;
  if (second.src) second.currentTime = place;
  drawNow();
}
function stopPlaying() {
  playing = false;
  main.pause();
  second.pause();
  drawPlaying();
}
async function play() {
  if (!take || !main.src) return;
  if (playing) return stopPlaying();
  wire();
  volumes();
  const ranges = kept(edit);
  seek(playable(ranges, place) ?? edit.from);
  playing = true;
  drawPlaying();
  try {
    await Promise.all([main.play(), second.src ? second.play() : null]);
    requestAnimationFrame(follow);
  } catch (error) {
    if ((error as DOMException).name === "AbortError") return;
    console.error(error);
    stopPlaying();
  }
}
/** The longest part leads: a still screen can end before the voice does. */
const leader = () => (second.src && (main.ended || second.duration > main.duration + 0.2) ? second : main);
function follow() {
  if (!playing || !take) return;
  const lead = leader();
  place = lead.currentTime;
  const next = playable(kept(edit), place);
  if (next === null || (lead.ended && place >= edit.to - 0.5)) {
    place = edit.to;
    stopPlaying();
    drawNow();
    return;
  }
  if (next > place + 0.02) seek(next);
  else if (second.src && !main.ended && !second.ended && !main.seeking && !second.seeking && Math.abs(main.currentTime - second.currentTime) > 0.12) {
    if (lead === main) second.currentTime = main.currentTime;
    else if (second.currentTime < main.duration) main.currentTime = second.currentTime;
  }
  drawNow();
  if (zoom > 1) {
    const x = (place / take.seconds) * strip.clientWidth;
    if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 60) scroll.scrollLeft = x - 60;
  }
  requestAnimationFrame(follow);
}

/* ---------- drawing ---------- */
const percent = (at: number) => `${(100 * at) / (take?.seconds || 1)}%`;
function drawPlaying() {
  app.classList.toggle("playing", playing);
  const button = $("#play");
  const label = playing ? t("Pausar") : t("Reproducir");
  button.setAttribute("aria-label", label);
  button.replaceChildren(line(playing ? "M8 5v14M16 5v14" : "M8 5l11 7-11 7z"));
}
function drawNow() {
  if (!take) return;
  $("#needle").style.left = percent(place);
  // Time as it will be in the finished video.
  const past = length(kept(edit).map(([from, to]): Range => [Math.min(from, place), Math.min(to, place)]));
  $("#now").replaceChildren(clock(past, true), el("span", {}, ` / ${clock(length(kept(edit)), true)}`));
}
function wave(canvas: HTMLCanvasElement, color: string, from: number, tall: number, wide: number) {
  const width = Math.min(8000, Math.round(canvas.clientWidth * (devicePixelRatio || 1)));
  const height = Math.round(canvas.clientHeight * (devicePixelRatio || 1));
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const pen = canvas.getContext("2d")!;
  const many = Math.max(1, Math.floor(width / wide));
  const total = peaks.voice.length;
  pen.fillStyle = color;
  for (let bar = 0; bar < many; bar++) {
    let most = 0;
    const end = Math.max(Math.floor((bar * total) / many) + 1, Math.floor(((bar + 1) * total) / many));
    for (let i = Math.floor((bar * total) / many); i < end; i++) most = Math.max(most, (peaks.voice[i] ?? 0) * edit.voice, (peaks.sound[i] ?? 0) * edit.sound);
    const side = Math.max(height * 0.015, Math.min(1, Math.sqrt(most)) * height * tall);
    pen.fillRect(bar * wide, height * from - side / 2, wide * 0.6, side);
  }
}
let asked = 0;
function drawTrack() {
  cancelAnimationFrame(asked);
  asked = requestAnimationFrame(() => {
    if (!take || !track.clientWidth) return;
    const pictures = thumbs.some(Boolean);
    track.width = 0;
    const width = Math.min(8000, Math.round(track.clientWidth * (devicePixelRatio || 1)));
    const height = Math.round(track.clientHeight * (devicePixelRatio || 1));
    Object.assign(track, { width, height });
    if (pictures) {
      const pen = track.getContext("2d")!;
      const high = height * 0.58;
      const first = thumbs.find(Boolean)!;
      const wide = Math.max(8, (first.width / first.height) * high);
      for (let x = 0; x < width; x += wide) {
        const thumb = thumbs[Math.min(11, Math.floor((12 * (x + wide / 2)) / width))] ?? first;
        pen.drawImage(thumb, x, 0, wide, high);
      }
    }
    wave(track, "#ff7fb2", pictures ? 0.79 : 0.5, pictures ? 0.38 : 0.8, 3 * (devicePixelRatio || 1));
    if (take.mode === "voice") {
      $<HTMLCanvasElement>("#bars").width = 0;
      wave($("#bars"), "#ff7fb2", 0.5, 0.9, 8 * (devicePixelRatio || 1));
    }
  });
}
function drawCamera() {
  const show = take?.mode === "both" && !!blobs.self && edit.cam.on;
  over.hidden = !show;
  film.classList.toggle("flip", take?.mode === "camera" && edit.cam.mirror);
  over.classList.toggle("flip", edit.cam.mirror);
  if (!show || !size[0]) return;
  const box = bubble(edit.cam, size[0], size[1], second.videoWidth / second.videoHeight || 16 / 9);
  Object.assign(over.style, {
    left: `${(100 * box.x) / size[0]}%`,
    top: `${(100 * box.y) / size[1]}%`,
    width: `${(100 * box.w) / size[0]}%`,
    height: `${(100 * box.h) / size[1]}%`,
    borderRadius: `${(100 * box.r) / box.w}% / ${(100 * box.r) / box.h}%`,
  });
}
/** How heavy the file will be, more or less. */
function guess(): number {
  if (!take) return 0;
  const long = length(kept(edit));
  if (edit.format === "wav") return long * 48_000 * 4;
  const sound = (long * AUDIO_RATE[edit.quality]) / 8;
  if (isAudio(edit.format)) return sound;
  if (untouched(edit, take.mode, take.resized)) return (take.bytes * long) / take.seconds;
  const [w, h] = fitSize(size[0] || 1920, size[1] || 1080, edit.size);
  // The recording says how much there is to describe: a still page needs far less than the limit.
  const full = videoRate(w, h, take.fps, edit.quality) / 8;
  const real = (take.bytes / take.seconds) * (w * h) / ((size[0] || w) * (size[1] || h)) * { light: 0.5, good: 1.1, best: 1.6 }[edit.quality];
  return long * Math.min(full, real) + sound;
}
function drawEdit() {
  if (!take) return;
  const one = take;
  const video = one.mode !== "voice";
  const audioOnly = isAudio(edit.format);
  // Timeline
  strip.style.width = `${zoom * 100}%`;
  const ends: Range[] = [[0, edit.from], [edit.to, one.seconds]];
  $("#gone").replaceChildren(
    ...ends.filter(([a, b]) => b > a).map(([a, b]) => el("i", { style: `left:${percent(a)};width:${percent(b - a)}` })),
    ...edit.cuts.map(([a, b]): Range => [Math.max(a, edit.from), Math.min(b, edit.to)]).filter(([a, b]) => b > a).map(([a, b]) =>
      el("button", { type: "button", style: `left:${percent(a)};width:${percent(b - a)}`, title: t("Recuperar este tramo"), "aria-label": t("Recuperar el tramo de {0} a {1}", clock(a, true), clock(b, true)), onclick: () => { picked = null; change(restore(edit, (a + b) / 2)); } }),
    ),
  );
  for (const [id, at] of [["from", edit.from], ["to", edit.to]] as const) {
    const grip = $(`#${id}`);
    grip.style.left = percent(at);
    grip.setAttribute("aria-valuemin", "0");
    grip.setAttribute("aria-valuemax", one.seconds.toFixed(1));
    grip.setAttribute("aria-valuenow", at.toFixed(1));
    grip.setAttribute("aria-valuetext", clock(at, true));
  }
  drawPicked();
  drawNow();
  drawTrack();
  $<HTMLButtonElement>("#less").disabled = zoom <= 1;
  $<HTMLButtonElement>("#more").disabled = one.seconds / zoom < 4;
  // Camera
  drawCamera();
  $("#face-box").hidden = one.mode !== "both" && one.mode !== "camera";
  $("#cam-row").hidden = $("#cam-more").hidden = one.mode !== "both";
  if (one.mode === "both") $("#cam-more").hidden = !edit.cam.on;
  camOn(edit.cam.on);
  flip(edit.cam.mirror);
  shape.set(edit.cam.shape);
  range("cam-size", edit.cam.size * 100);
  for (const button of document.querySelectorAll<HTMLButtonElement>("#corners button")) button.setAttribute("aria-pressed", String(button.value === `${edit.cam.x} ${edit.cam.y}`));
  // Sound
  volumes();
  const has = (part: "screen" | "self") => one.parts.some((info) => info.part === part && info.sound);
  $("#voice-box").hidden = !has("self");
  $("#sounds-box").hidden = !has("screen");
  $("#volume-box").hidden = !has("self") && !has("screen");
  $("#quiet").hidden = !has("self");
  $<HTMLButtonElement>("#quiet").disabled = !looked;
  range("voice", edit.voice * 100);
  range("sounds", edit.sound * 100);
  $("#voice-value").textContent = t("{0} %", Math.round(edit.voice * 100));
  $("#sounds-value").textContent = t("{0} %", Math.round(edit.sound * 100));
  // File
  videoFormat.set(audioOnly ? "mp3" : edit.format);
  audioFormat.set(edit.format);
  $("#video-format").hidden = !video;
  $("#audio-format").hidden = !audioOnly;
  $("#size-box").hidden = audioOnly;
  $("#quality-box").hidden = edit.format === "wav";
  sizes.set(String(edit.size));
  quality.set(edit.quality);
  const silent = audioOnly && !has("self") && !has("screen");
  $("#sum").textContent = silent ? t("Esta grabación no tiene sonido.") : t("{0} · unos {1}", clock(length(kept(edit))), bytes(guess()));
  if (!exporting && !exporter.dataset.state) exporter.disabled = silent || !(blobs.screen ?? blobs.self);
  $("#raw").hidden = !(blobs.screen ?? blobs.self);
}
function range(id: string, value: number) {
  const input = $<HTMLInputElement>(`#${id}`);
  input.value = String(value);
  input.style.setProperty("--p", `${((+input.value - +input.min) / (+input.max - +input.min)) * 100}%`);
}
function drawPicked() {
  const box = $("#picked");
  box.hidden = !picked;
  $<HTMLButtonElement>("#cut").disabled = !picked;
  if (picked) Object.assign(box.style, { left: percent(picked[0]), width: percent(picked[1] - picked[0]) });
}

/* ---------- timeline ---------- */
const timeAt = (x: number) => {
  const box = strip.getBoundingClientRect();
  return Math.min(1, Math.max(0, (x - box.left) / box.width)) * (take?.seconds ?? 0);
};
strip.addEventListener("pointerdown", (event) => {
  const target = event.target as Element;
  if (!take || event.button || target.closest("#gone button")) return;
  event.preventDefault();
  strip.setPointerCapture(event.pointerId);
  const grip = target.closest<HTMLElement>(".grip");
  grip?.focus();
  const start = timeAt(event.clientX);
  const x = event.clientX;
  let moved = false;
  if (playing) stopPlaying();
  const move = (now: PointerEvent) => {
    if (!moved && Math.abs(now.clientX - x) < 4) return;
    moved = true;
    const at = timeAt(now.clientX);
    if (grip) return pull(grip.id as "from" | "to", at);
    picked = [Math.max(edit.from, Math.min(start, at)), Math.min(edit.to, Math.max(start, at))];
    if (picked[1] <= picked[0]) picked = null;
    drawPicked();
    seek(at);
  };
  const up = () => {
    strip.removeEventListener("pointermove", move);
    strip.removeEventListener("pointerup", up);
    strip.removeEventListener("pointercancel", up);
    if (moved || grip) return;
    picked = null;
    drawPicked();
    seek(start);
  };
  strip.addEventListener("pointermove", move);
  strip.addEventListener("pointerup", up);
  strip.addEventListener("pointercancel", up);
});
function pull(end: "from" | "to", at: number) {
  const next = take && trim(edit, end, at, take.seconds);
  if (!next) return;
  picked = null;
  change(next, end);
  seek(edit[end]);
}
for (const end of ["from", "to"] as const)
  $(`#${end}`).addEventListener("keydown", (event) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    event.stopPropagation();
    pull(end, edit[end] + by * (event.shiftKey ? 1 : 0.1));
  });
function mark(end: 0 | 1) {
  if (!take) return;
  const at = Math.min(edit.to, Math.max(edit.from, place));
  // The other side stays where it was if it still makes sense.
  const other = picked && (end ? picked[0] < at : picked[1] > at) ? picked[end ? 0 : 1] : end ? edit.from : edit.to;
  picked = end ? [other, at] : [at, other];
  if (picked[1] - picked[0] < 0.01) picked = null;
  drawPicked();
}
function cutPicked() {
  if (!picked) return;
  const [from, to] = picked;
  // Up to an end, taking a piece out is the same as trimming.
  const next = from <= edit.from + 0.001 ? take && trim(edit, "from", to, take.seconds) : to >= edit.to - 0.001 ? take && trim(edit, "to", from, take.seconds) : cut(edit, picked);
  if (!next || length(kept(next)) >= length(kept(edit))) return toast(t("No puedes quitar toda la grabación."));
  if (playing) stopPlaying();
  picked = null;
  change(next);
  seek(playable(kept(edit), from) ?? edit.from);
}
$("#in").addEventListener("click", () => mark(0));
$("#out").addEventListener("click", () => mark(1));
$("#cut").addEventListener("click", cutPicked);
$("#play").addEventListener("click", () => void play());
$("#big").addEventListener("click", () => void play());
main.addEventListener("click", () => void play());
function setZoom(next: number) {
  if (!take) return;
  zoom = Math.min(64, Math.max(1, next));
  drawEdit();
  scroll.scrollLeft = (place / take.seconds) * strip.clientWidth - scroll.clientWidth / 2;
}
$("#less").addEventListener("click", () => setZoom(zoom / 2));
$("#more").addEventListener("click", () => setZoom(zoom * 2));
new ResizeObserver(drawTrack).observe(track);

addEventListener("keydown", (event) => {
  if (!take || app.dataset.at !== "edit" || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as Element;
  if (target.matches("input:not([type=range]), select, textarea") || target.closest(".menu")) return;
  const slider = target.matches("input, #over");
  const key = event.key.toLowerCase();
  if (key === " " && !target.matches("button, a")) void play();
  else if (key === "i") mark(0);
  else if (key === "o") mark(1);
  else if ((key === "delete" || key === "backspace") && picked) cutPicked();
  else if (key === "escape" && picked) {
    picked = null;
    drawPicked();
  } else if (!slider && (key === "arrowleft" || key === "arrowright")) {
    if (playing) stopPlaying();
    seek(place + (key === "arrowleft" ? -1 : 1) * (event.shiftKey ? 1 : 0.1));
  } else return;
  event.preventDefault();
});

/* ---------- camera ---------- */
const cam = (next: Partial<Edit["cam"]>, name = "") => change({ cam: { ...edit.cam, ...next } }, name);
const camOn = bindToggle("cam-on", (on) => cam({ on }));
const flip = bindToggle("flip", (mirror) => cam({ mirror }));
const shape = bindSeg("shape", (value) => cam({ shape: value as Edit["cam"]["shape"] }));
$<HTMLInputElement>("#cam-size").addEventListener("input", ({ target }) => cam({ size: +(target as HTMLInputElement).value / 100 }, "cam-size"));
$("#corners").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (!button) return;
  const [x, y] = button.value.split(" ").map(Number);
  cam({ x, y });
});
over.addEventListener("pointerdown", (event) => {
  if (event.button) return;
  over.setPointerCapture(event.pointerId);
  const box = film.getBoundingClientRect();
  const free = [box.width - over.offsetWidth, box.height - over.offsetHeight];
  const { x, y } = edit.cam;
  const name = `cam-${event.timeStamp}`;
  const clamp = (value: number) => {
    const inside = Math.min(1, Math.max(0, value));
    // Close to an edge it snaps, so it is easy to leave it well placed.
    return inside < 0.03 ? 0 : inside > 0.97 ? 1 : inside;
  };
  const move = (now: PointerEvent) => cam({ x: clamp(x + (now.clientX - event.clientX) / Math.max(1, free[0])), y: clamp(y + (now.clientY - event.clientY) / Math.max(1, free[1])) }, name);
  over.addEventListener("pointermove", move);
  const up = () => over.removeEventListener("pointermove", move);
  over.addEventListener("pointerup", up, { once: true });
  over.addEventListener("pointercancel", up, { once: true });
});
over.addEventListener("keydown", (event) => {
  const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!by) return;
  event.preventDefault();
  const to = (value: number, add: number) => Math.round(Math.min(1, Math.max(0, value + add * 0.05)) * 100) / 100;
  cam({ x: to(edit.cam.x, by[0]), y: to(edit.cam.y, by[1]) }, "cam-keys");
});
second.addEventListener("loadedmetadata", drawCamera);

/* ---------- sound ---------- */
$<HTMLInputElement>("#voice").addEventListener("input", ({ target }) => change({ voice: +(target as HTMLInputElement).value / 100 }, "voice"));
$<HTMLInputElement>("#sounds").addEventListener("input", ({ target }) => change({ sound: +(target as HTMLInputElement).value / 100 }, "sounds"));
$("#quiet").addEventListener("click", () => {
  const found = pauses(peaks.voice, STEP, edit.sound > 0 ? peaks.sound : []);
  const next = found.length ? cut(edit, ...found) : null;
  const less = next ? length(kept(edit)) - length(kept(next)) : 0;
  if (!next || less < 0.3) return toast(t("No encontramos silencios largos."));
  if (playing) stopPlaying();
  picked = null;
  const many = next.cuts.length - edit.cuts.length;
  change(next);
  seek(playable(kept(edit), place) ?? edit.from);
  toast(t(many < 2 ? "Quitamos {0} silencio: {1} s menos" : "Quitamos {0} silencios: {1} s menos", Math.max(1, many), less.toLocaleString(LOCALE, { maximumFractionDigits: 1 })), { name: t("Deshacer"), run: () => history.undo() });
});

/* ---------- file ---------- */
const videoFormat = bindSeg("video-format", (value) => change({ format: value as Edit["format"] }));
const audioFormat = bindSeg("audio-format", (value) => change({ format: value as Edit["format"] }));
const sizes = bindSeg("size", (value) => change({ size: +value as Edit["size"] }));
const quality = bindSeg("quality", (value) => change({ quality: value as Edit["quality"] }));
$<HTMLInputElement>("#name").addEventListener("input", ({ target }) => {
  if (!take) return;
  take.name = (target as HTMLInputElement).value.trim() || t("Grabación");
  keep();
  drawList();
});

const fileOf = (one: Take) => fileName(one.name.replace(/\./g, ""), t("grabacion"));
exporter.addEventListener("click", async () => {
  if (!take || exporting) return;
  const one = take;
  // What was asked for, even if the settings change on the way.
  const wanted = edit;
  if (playing) stopPlaying();
  const label = $("span", exporter);
  const bar = $("b", exporter);
  const mine = new AbortController();
  exporting = mine;
  const file = `out-${crypto.randomUUID()}`;
  const release = hold(file);
  const discard = () => void dropFile(file).finally(release);
  exporter.dataset.state = "run";
  bar.style.cssText = "transform:scaleX(0);transition:transform .2s";
  label.textContent = t("Preparando…");
  $("#cancel").hidden = false;
  let state = "ok";
  let text = t("Listo");
  try {
    const made = await ask({ do: "export", ...blobs, edit: wanted, mode: one.mode, fps: one.fps, resized: one.resized, name: file }, (note) => {
      if (note.is !== "progress") return;
      bar.style.transform = `scaleX(${note.at})`;
      label.textContent = t("{0} %", Math.floor(note.at * 100));
    }, mine.signal);
    await saveFile(`${fileOf(one)}.${wanted.format}`, made!);
    // The browser is still copying it to the downloads folder.
    setTimeout(discard, 120_000);
  } catch (error) {
    discard();
    state = mine.signal.aborted ? "" : "bad";
    text = state ? t("No se pudo, intenta de nuevo") : t("Descargar");
    if (state) {
      console.error(error);
      toast(error instanceof Failed && error.why === "codec" ? t("Este navegador no puede crear ese formato. Prueba con otro o descárgala sin cambios.") : t("No se pudo crear el archivo. Prueba con otro formato o descárgala sin cambios."));
    }
  }
  exporting = null;
  bar.style.cssText = "";
  $("#cancel").hidden = true;
  if (state) exporter.dataset.state = state;
  else delete exporter.dataset.state;
  label.textContent = text;
  setTimeout(() => {
    if (exporting) return;
    delete exporter.dataset.state;
    label.textContent = t("Descargar");
    drawEdit();
  }, state ? 1800 : 0);
});
$("#cancel").addEventListener("click", () => exporting?.abort(new DOMException("", "AbortError")));
$("#raw").addEventListener("click", async () => {
  if (!take) return;
  // Screen and camera are two files, just as they were recorded.
  for (const [part, blob] of Object.entries(blobs)) {
    if (!blob) continue;
    const kind = part === "self" && blobs.screen ? (take.mode === "both" ? t("camara") : t("voz")) : "";
    const end = blob.type.startsWith("audio/mp4") ? "m4a" : blob.type.split("/")[1];
    await saveFile(`${fileOf(take)}${kind && `-${kind}`}.${end}`, blob);
  }
});
addEventListener("beforeunload", (event) => {
  if (exporting) event.preventDefault();
});

/* ---------- start ---------- */
$("#new").addEventListener("click", () => {
  turn++;
  close();
  toSetup();
  drawList();
});
prepare((made) => {
  takes.unshift(made);
  drawList();
  void openTake(made, true);
});
drawList();
void (async () => {
  try {
    const [all, busy] = [await list(), await held()];
    let found = 0;
    for (const one of all) {
      if (busy.has(one.id)) continue;
      if (one.done) {
        // Too short to be anything: it is not listed, so it should not take up space either.
        const release = one.seconds < 0.5 ? await claim(one.id) : null;
        if (release) await remove(one).finally(release);
        continue;
      }
      // The tab closed in the middle: what was saved is still good.
      one.done = true;
      if (one.seconds < 0.5) {
        await remove(one);
        continue;
      }
      found++;
      await put(one);
    }
    takes = [...takes, ...all.filter((one) => one.done && one.seconds >= 0.5 && !takes.some((other) => other.id === one.id))];
    drawList();
    if (found) toast(t("Recuperamos una grabación que quedó a medias."));
    await sweep();
  } catch (error) {
    console.error(error);
  }
})();
