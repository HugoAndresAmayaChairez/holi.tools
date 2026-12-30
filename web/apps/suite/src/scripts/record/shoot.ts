import { LANG, t } from "../../lib/i18n";
import { clock, type Mode } from "../../lib/record/edit";
import { Recorder } from "../../lib/record/recorder";
import { hold, put, type Take } from "../../lib/record/takes";
import { startWith } from "../start";
import { $, bindSeg, bindToggle, el, line, store, toast } from "../ui";

/** Everything before the recording ends: choosing, permissions, previews and the recording itself. */
interface Setup {
  mode: Mode;
  mic: boolean;
  micId: string;
  camId: string;
  sound: boolean;
  count: boolean;
  fps: 30 | 60;
}
const KEY = "holi.record";
const canShare = !!navigator.mediaDevices?.getDisplayMedia;
const canRecord = !!navigator.mediaDevices?.getUserMedia && "MediaRecorder" in window;
const setup: Setup = { mode: canShare ? "screen" : "camera", mic: true, micId: "", camId: "", sound: true, count: true, fps: 30, ...store.read<Partial<Setup>>(KEY) };
if (!canShare && (setup.mode === "screen" || setup.mode === "both")) setup.mode = "camera";

const app = $("#app");
const face = $("#face");
const mirror = $<HTMLVideoElement>("#mirror");
const start = $<HTMLButtonElement>("#start");
const PAUSE = "M8 5v14M16 5v14";
const PLAY = "M8 5l11 7-11 7z";
const title = document.title;

let mic: MediaStream | null = null;
let cam: MediaStream | null = null;
let context: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let listening: MediaStreamAudioSourceNode | null = null;
let busy = false;
let finished: (take: Take) => void = () => {};

const withCam = () => setup.mode === "both" || setup.mode === "camera";
const withScreen = () => setup.mode === "screen" || setup.mode === "both";
const withMic = () => setup.mic || setup.mode === "voice";
const stopAll = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

function why(error: unknown, thing: "mic" | "cam"): string {
  const name = (error as DOMException)?.name;
  if (name === "NotAllowedError") return thing === "mic" ? t("El navegador no nos deja usar el micrófono. Dale permiso en el candado de la barra de direcciones.") : t("El navegador no nos deja usar la cámara. Dale permiso en el candado de la barra de direcciones.");
  if (name === "NotFoundError" || name === "OverconstrainedError") return thing === "mic" ? t("No encontramos un micrófono.") : t("No encontramos una cámara.");
  return thing === "mic" ? t("El micrófono no respondió. Quizá otro programa lo está usando.") : t("La cámara no respondió. Quizá otro programa la está usando.");
}

/* ---------- microphone ---------- */
async function openMic(): Promise<MediaStream> {
  if (mic?.getAudioTracks()[0]?.readyState === "live") return mic;
  const ask = (deviceId?: string) => navigator.mediaDevices.getUserMedia({ audio: { ...(deviceId && { deviceId: { exact: deviceId } }), echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  // A microphone that is no longer plugged in should not stop anyone.
  const opened = await ask(setup.micId).catch((error) => ((error as DOMException).name === "OverconstrainedError" || (error as DOMException).name === "NotFoundError") && setup.micId ? ask() : Promise.reject(error));
  if (app.dataset.at === "edit") {
    stopAll(opened);
    throw new DOMException("", "AbortError");
  }
  mic = opened;
  context ??= new AudioContext();
  void context.resume();
  analyser ??= Object.assign(context.createAnalyser(), { fftSize: 1024 });
  listening?.disconnect();
  listening = context.createMediaStreamSource(opened);
  listening.connect(analyser);
  await devices();
  draw();
  return opened;
}
function closeMic() {
  listening?.disconnect();
  listening = null;
  stopAll(mic);
  mic = null;
}
async function openCam(): Promise<MediaStream> {
  if (cam?.getVideoTracks()[0]?.readyState === "live") return cam;
  const big = setup.mode === "camera";
  const ask = (deviceId?: string) => navigator.mediaDevices.getUserMedia({ video: { ...(deviceId && { deviceId: { exact: deviceId } }), width: { ideal: big ? 1920 : 1280 }, height: { ideal: big ? 1080 : 720 }, frameRate: { ideal: 30 }, facingMode: "user" } });
  const opened = await ask(setup.camId).catch((error) => ((error as DOMException).name === "OverconstrainedError" || (error as DOMException).name === "NotFoundError") && setup.camId ? ask() : Promise.reject(error));
  if (!withCam() || app.dataset.at === "edit") {
    // The person changed their mind while the browser was asking.
    stopAll(opened);
    throw new DOMException("", "AbortError");
  }
  cam = opened;
  mirror.srcObject = cam;
  await devices();
  draw();
  return cam;
}
function closeCam() {
  stopAll(cam);
  cam = null;
  mirror.srcObject = null;
}
async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  for (const [kind, id, stream] of [["audioinput", "mics", mic], ["videoinput", "cams", cam]] as const) {
    const found = all.filter((one) => one.kind === kind && one.label && one.deviceId !== "communications");
    const select = $<HTMLSelectElement>(`#${id}`);
    const current = stream?.getTracks()[0]?.getSettings().deviceId;
    select.replaceChildren(...found.map((one) => el("option", { value: one.deviceId, selected: one.deviceId === current }, one.label)));
    $(`#${id}-box`).hidden = !found.length || !stream;
  }
}
async function tryMic() {
  try {
    await openMic();
  } catch (error) {
    if ((error as DOMException).name !== "AbortError") toast(why(error, "mic"));
  }
}
async function tryCam() {
  try {
    await openCam();
  } catch (error) {
    if ((error as DOMException).name !== "AbortError") toast(why(error, "cam"));
  }
}

/* ---------- live level ---------- */
const samples = new Float32Array(1024);
let trail: number[] = [];
let shown = 0;
function level(): number {
  if (!analyser || !mic?.getAudioTracks()[0]?.enabled) return 0;
  analyser.getFloatTimeDomainData(samples);
  let most = 0;
  for (const value of samples) most = Math.max(most, Math.abs(value));
  return most;
}
function pulse(time: number) {
  requestAnimationFrame(pulse);
  if (time - shown < 45 || app.dataset.at === "edit") return;
  shown = time;
  const loud = level();
  $("#meter i").style.setProperty("--v", String(Math.min(1, Math.sqrt(loud))));
  if (setup.mode !== "voice") return;
  const canvas = $<HTMLCanvasElement>("#wave");
  const { clientWidth: width, clientHeight: height } = canvas;
  const dpr = devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * dpr)) Object.assign(canvas, { width: Math.round(width * dpr), height: Math.round(height * dpr) });
  const pen = canvas.getContext("2d")!;
  const many = Math.max(1, Math.floor(width / 10));
  trail.push(Math.sqrt(loud));
  trail = trail.slice(-many);
  pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  pen.clearRect(0, 0, width, height);
  pen.fillStyle = "#ff7fb2";
  for (let i = 0; i < many; i++) {
    const tall = Math.max(6, (trail[trail.length - many + i] ?? 0) * height);
    pen.beginPath();
    pen.roundRect(i * 10 + 2, (height - tall) / 2, 6, tall, 3);
    pen.fill();
  }
}

/* ---------- setup ---------- */
const NOTES: Record<Mode, string> = {
  screen: t("Al empezar eliges toda la pantalla, una ventana o una pestaña."),
  both: t("Tu cámara se graba aparte: después puedes moverla, cambiar su tamaño o quitarla."),
  camera: t("Solo tu cámara, a pantalla completa."),
  voice: t("Solo sonido, para notas de voz, clases o un podcast."),
};
function draw() {
  app.dataset.mode = setup.mode;
  for (const button of document.querySelectorAll<HTMLButtonElement>("#modes button")) {
    button.setAttribute("aria-pressed", String(button.value === setup.mode));
    if (!canShare && (button.value === "screen" || button.value === "both")) button.disabled = true;
  }
  $("#mode-note").textContent = canShare ? NOTES[setup.mode] : t("Este navegador no permite grabar la pantalla. En una computadora sí se puede. Aquí puedes grabar tu cámara y tu voz.");
  $("#mic-box .toggle-row").hidden = false;
  $("#mic").hidden = setup.mode === "voice";
  $("#mic-more").hidden = !withMic();
  $("#meter").hidden = !mic;
  $("#try").hidden = !!mic;
  $("#mics-box").hidden ||= !mic;
  $("#cam-box").hidden = !withCam();
  $("#see").hidden = !!cam;
  $("#cams-box").hidden ||= !cam;
  $("#sound-row").hidden = !withScreen();
  $("#fps-box").hidden = !withScreen();
  face.classList.toggle("on", !!cam);
  const live = app.dataset.at === "live";
  const say = $("#say");
  say.hidden = live || (setup.mode === "camera" && !!cam);
  say.textContent = setup.mode === "voice" ? (mic ? t("Habla para probar tu micrófono") : t("Tu voz se verá aquí")) : setup.mode === "camera" ? t("Enciende tu cámara para verte") : t("Elige qué mostrar cuando empieces");
}
function change(next: Partial<Setup>) {
  Object.assign(setup, next);
  store.write(KEY, setup);
  if (!withCam()) closeCam();
  if (!withMic()) closeMic();
  draw();
}
$("#modes").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (!button || busy) return;
  change({ mode: button.value as Mode });
  if (withCam()) void tryCam();
});
startWith((mode) => {
  if (!busy && mode in NOTES && (canShare || (mode !== "screen" && mode !== "both"))) change({ mode: mode as Mode });
});
const setMic = bindToggle("mic", (on) => change({ mic: on }));
const setSound = bindToggle("sound", (on) => change({ sound: on }));
const setCount = bindToggle("count-down", (on) => change({ count: on }));
const fps = bindSeg("fps", (value) => change({ fps: value === "60" ? 60 : 30 }));
$("#try").addEventListener("click", () => void tryMic());
$("#see").addEventListener("click", () => void tryCam());
$<HTMLSelectElement>("#mics").addEventListener("change", ({ target }) => {
  closeMic();
  change({ micId: (target as HTMLSelectElement).value });
  void tryMic();
});
$<HTMLSelectElement>("#cams").addEventListener("change", ({ target }) => {
  closeCam();
  change({ camId: (target as HTMLSelectElement).value });
  void tryCam();
});

/* ---------- recording ---------- */
interface Live {
  recorder: Recorder;
  take: Take;
  screen: MediaStream | null;
  release: () => void;
  timer: number;
  awake: WakeLockSentinel | null;
}
let live: Live | null = null;
let ending = false;
let small: Window | null = null;

/** Three seconds to get ready. False when the person changes their mind. */
function countdown(): Promise<boolean> {
  const box = $("#ready");
  box.hidden = false;
  return new Promise((resolve) => {
    let left = 3;
    const end = (go: boolean) => {
      clearInterval(timer);
      removeEventListener("keydown", stop);
      box.removeEventListener("click", cancel);
      box.hidden = true;
      document.title = title;
      resolve(go);
    };
    const cancel = () => end(false);
    const stop = (event: KeyboardEvent) => event.key === "Escape" && cancel();
    const tick = () => {
      if (!left) return end(true);
      box.replaceChildren(el("b", {}, String(left)));
      document.title = `${left}…`;
      left--;
    };
    const timer = setInterval(tick, 1000);
    addEventListener("keydown", stop);
    box.addEventListener("click", cancel);
    tick();
  });
}

const nameNow = () => t("Grabación del {0}", new Intl.DateTimeFormat(LANG === "en" ? "en-US" : "es-MX", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date()));

async function begin() {
  if (busy || live) return;
  if (!canRecord) return toast(t("Este navegador no puede grabar. Prueba con la versión más reciente de Chrome, Edge, Firefox o Safari."));
  busy = true;
  start.disabled = true;
  let screen: MediaStream | null = null;
  let shared = !withScreen();
  try {
    if (withScreen()) {
      // This one goes first: the browser only allows it right after a click.
      try {
        screen = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: setup.fps, max: setup.fps }, width: { max: 3840 }, height: { max: 2160 } },
          audio: setup.sound && { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          systemAudio: setup.sound ? "include" : "exclude",
          surfaceSwitching: "include",
          selfBrowserSurface: "exclude",
          monitorTypeSurfaces: "include",
        } as DisplayMediaStreamOptions);
      } catch (error) {
        if ((error as DOMException).name !== "NotAllowedError") toast(t("No se pudo compartir la pantalla. Intenta de nuevo."));
        // On a Mac the system can refuse even after choosing.
        else if (/system/i.test((error as Error).message)) toast(t("Tu sistema no deja que el navegador grabe la pantalla. Dale permiso en Privacidad y seguridad, Grabación de pantalla."));
        return;
      }
    }
    shared = true;
    if (withMic())
      try {
        await openMic();
      } catch (error) {
        toast(why(error, "mic"));
        stopAll(screen);
        return;
      }
    if (withCam())
      try {
        await openCam();
      } catch (error) {
        toast(why(error, "cam"));
        stopAll(screen);
        return;
      }
    if (setup.count && !(await countdown())) return stopAll(screen);
    if (screen && screen.getVideoTracks()[0].readyState === "ended") return toast(t("Dejaste de compartir antes de empezar."));
    await roll(screen);
  } catch (error) {
    console.error(error);
    stopAll(screen);
    app.dataset.at = "setup";
    toast(t("No se pudo empezar a grabar. Revisa que haya espacio libre e intenta de nuevo."));
  } finally {
    // It did not start: nothing should stay on.
    if (shared && !live) rest();
    busy = false;
    start.disabled = false;
    draw();
  }
}

async function roll(screen: MediaStream | null) {
  const mode = setup.mode;
  const take: Take = { id: crypto.randomUUID(), name: nameNow(), created: Date.now(), mode, seconds: 0, fps: screen ? setup.fps : 30, done: false, parts: [], ready: [], resized: false, bytes: 0 };
  const own = [...(withCam() ? cam!.getVideoTracks() : []), ...(withMic() ? mic!.getAudioTracks() : [])];
  for (const track of own) track.enabled = true;
  const release = hold(take.id);
  let recorder: Recorder;
  try {
    recorder = new Recorder(
      take,
      { ...(screen && { screen }), ...(own.length && { self: new MediaStream(own) }) },
      (error) => {
        if (!live) return;
        console.error(error);
        toast(t("Se detuvo la grabación, quizá por falta de espacio. Guardamos lo que llevabas."));
        void end();
      },
      () => void put(take).catch(() => {}),
    );
    await put(take);
    recorder.start();
  } catch (error) {
    release();
    throw error;
  }
  live = { recorder, take, screen, release, timer: 0, awake: null };
  navigator.wakeLock?.request("screen").then((lock) => (live ? (live.awake = lock) : void lock.release()), () => {});

  const [picture] = screen?.getVideoTracks() ?? [];
  picture?.addEventListener("ended", () => void end());
  // The camera or the microphone alone: nothing is left to record without them.
  for (const track of own)
    track.addEventListener("ended", () => {
      if (!live || ending) return;
      if (!screen && track === own[0]) void end();
      else if (track.kind === "video") toast(t("Se desconectó la cámara. Seguimos grabando la pantalla."));
      else toast(screen ? t("Se desconectó el micrófono. Seguimos grabando la pantalla.") : t("Se desconectó el micrófono. Seguimos grabando tu cámara, sin voz."));
    });

  const size = () => `${picture?.getSettings().width}×${picture?.getSettings().height}`;
  const first = size();
  live.timer = window.setInterval(() => {
    if (picture && size() !== first) take.resized = true;
    tick();
  }, 250);
  app.dataset.at = "live";
  $("#time").hidden = false;
  $("#mute").hidden = !withMic();
  $("#float").hidden = !screen || !("documentPictureInPicture" in window);
  const heard = !!screen?.getAudioTracks().length;
  $("#live-note").textContent = !screen
    ? ""
    : heard
      ? t("Se graba la pantalla con su sonido.")
      : setup.sound
        ? t("Lo que elegiste no trae sonido. Una pestaña o toda la pantalla sí pueden incluirlo, según tu sistema.")
        : t("Se graba la pantalla sin su sonido.");
  controls();
  tick();
  $("#stop").focus();
}
function tick() {
  if (!live) return;
  const { recorder } = live;
  const now = clock(recorder.seconds);
  $("#time").textContent = now;
  $("#time").dataset.paused = String(recorder.paused);
  document.title = `${recorder.paused ? "❚❚" : "●"} ${now}`;
  const other = small?.document.querySelector<HTMLElement>("#time");
  if (other) {
    other.textContent = now;
    other.style.opacity = recorder.paused ? "0.5" : "1";
  }
}
function controls() {
  if (!live) return;
  const { paused } = live.recorder;
  const muted = !!mic && !mic.getAudioTracks()[0]?.enabled;
  for (const doc of [document, small?.document]) {
    const pause = doc?.querySelector<HTMLButtonElement>("#pause");
    if (pause) {
      pause.setAttribute("aria-pressed", String(paused));
      pause.setAttribute("aria-label", paused ? t("Continuar") : t("Pausar"));
      pause.replaceChildren(line(paused ? PLAY : PAUSE), el("span", {}, paused ? t("Continuar") : t("Pausar")));
    }
    const mute = doc?.querySelector<HTMLButtonElement>("#mute");
    if (mute) {
      mute.setAttribute("aria-pressed", String(muted));
      mute.setAttribute("aria-label", t("Silenciar"));
      const label = mute.querySelector("span");
      if (label) label.textContent = muted ? t("En silencio") : t("Silenciar");
    }
  }
}
function pause() {
  live?.recorder.pause(!live.recorder.paused);
  controls();
  tick();
}
function mute() {
  const track = mic?.getAudioTracks()[0];
  if (track) track.enabled = !track.enabled;
  controls();
}
async function end() {
  if (!live || ending) return;
  ending = true;
  const { recorder, take, screen, release, timer, awake } = live;
  clearInterval(timer);
  $<HTMLButtonElement>("#stop").disabled = true;
  try {
    await recorder.stop();
    take.done = true;
    await put(take);
  } catch (error) {
    console.error(error);
    toast(t("No pudimos guardar el final. Buscamos lo que sí se guardó."));
  }
  live = null;
  ending = false;
  stopAll(screen);
  closeMic();
  closeCam();
  small?.close();
  void awake?.release().catch(() => {});
  document.title = title;
  $("#time").hidden = true;
  $<HTMLButtonElement>("#stop").disabled = false;
  finished(take);
  release();
}

/** A little window that stays on top while another program is in front. */
async function float() {
  if (small) return small.close();
  const pip = (window as unknown as { documentPictureInPicture: { requestWindow(size: { width: number; height: number }): Promise<Window> } }).documentPictureInPicture;
  try {
    small = await pip.requestWindow({ width: 270, height: cam ? 250 : 120 });
  } catch {
    return toast(t("No se pudo abrir la ventana flotante."));
  }
  const doc = small.document;
  doc.documentElement.lang = LANG;
  const button = (id: string, label: string, d: string, onclick: () => void) => el("button", { type: "button", id, "aria-label": label, title: label, onclick }, line(d, 22));
  const buttons = [
    button("pause", t("Pausar"), PAUSE, pause),
    ...(withMic() ? [button("mute", t("Silenciar"), "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21", mute)] : []),
    button("stop", t("Terminar"), "M7 7h10v10H7z", () => void end()),
  ];
  doc.head.append(
    el("style", {}, "body{margin:0;height:100vh;display:flex;flex-direction:column;background:#17151f;color:#fff;font:700 22px system-ui}video{flex:1;min-height:0;width:100%;object-fit:cover;transform:scaleX(-1)}div{display:flex;align-items:center;gap:6px;padding:10px}#time{flex:1;padding-left:6px;font-variant-numeric:tabular-nums}button{width:44px;height:44px;border:0;border-radius:12px;background:#38334a;color:#fff;display:grid;place-items:center;cursor:pointer}button span{display:none}button[aria-pressed=true]{background:#ff7fb2;color:#17151f}#stop{background:#ffd23f;color:#17151f}"),
  );
  if (cam) doc.body.append(el("video", { muted: true, autoplay: true, playsInline: true, srcObject: cam }));
  doc.body.append(el("div", {}, el("span", { id: "time" }), ...buttons));
  small.addEventListener("pagehide", () => (small = null));
  controls();
  tick();
}

start.addEventListener("click", () => void begin());
$("#pause").addEventListener("click", pause);
$("#mute").addEventListener("click", mute);
$("#stop").addEventListener("click", () => void end());
$("#float").addEventListener("click", () => void float());
addEventListener("beforeunload", (event) => {
  if (live) event.preventDefault();
});

/** Get the page ready and say where finished recordings go. */
export function prepare(done: (take: Take) => void): void {
  finished = done;
  setMic(setup.mic);
  setSound(setup.sound);
  setCount(setup.count);
  fps.set(String(setup.fps));
  draw();
  requestAnimationFrame(pulse);
}
export function toSetup(): void {
  app.dataset.at = "setup";
  draw();
}
/** Also while getting ready: nothing else should open then. */
export const recording = () => busy || !!live;
/** Turn the microphone and the camera off. */
export function rest(): void {
  closeMic();
  closeCam();
}
