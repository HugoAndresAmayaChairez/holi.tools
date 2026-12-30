import init from "@holi/wasm-qr-paths";
import { enter, routeOf, type Room, type Route } from "../../lib/drop/connect";
import { thisDevice } from "../../lib/drop/device";
import { MAX_TEXT, newCode, onlyLink, readCode, showCode, showSize, showTime, type Device } from "../../lib/drop/protocol";
import { Session, type Note, type Peer, type Transfer } from "../../lib/drop/session";
import { sweep } from "../../lib/drop/store";
import { DEFAULT_DESIGN } from "../../lib/qr/design";
import { makePaths } from "../../lib/qr/engine";
import { codeScene, toSvg } from "../../lib/qr/scene";
import { saveFile } from "../../lib/files";
import { takeFiles } from "../files";
import { $, bindToggle, drawing, el, line, store, toast } from "../ui";
import { colorOf, face, makeBridge } from "./bridge";

const HOST = "holi.drop.host";
const TOUCH = matchMedia("(pointer: coarse)").matches;
const app = $(".app");
const list = $("#list");
const text = $<HTMLTextAreaElement>("#text");
const me = thisDevice();
const bridge = makeBridge();

// ---- The room: ours when we made the code, theirs when it came in the link

let mine = "";
try {
  mine = sessionStorage.getItem(HOST) ?? "";
} catch {
  // Without storage a reload shows the joining screen, which works the same.
}
let code = readCode(location.hash);
const host = !code || code === mine;
if (!code) {
  code = newCode();
  history.replaceState(null, "", `#${code}`);
  try {
    sessionStorage.setItem(HOST, code);
  } catch {
    // Same as above.
  }
}
const link = `${location.origin}${location.pathname}#${code}`;
let everMet = false;
const met = new Set<Peer>();
let troubled = false;
let room: Room;

function go(next: string) {
  location.hash = next;
  location.reload();
}

function askFor(title: string, note: string) {
  $("#ask").textContent = title;
  $("#ask-note").textContent = note;
}

// ---- Files and texts, newest first

type Row = { root: HTMLLIElement; update(): void };
const rows = new Map<string, Row>();
const transfers = new Map<string, Transfer>();
/** Chosen before anyone connected. */
let pending: File[] = [];
const saved = new Set<string>();
let auto = store.read<boolean>("holi.drop.auto") === true;

function statusOf(t: Transfer): string {
  const whole = showSize(t.size);
  switch (t.state) {
    case "wait":
      return `${whole} · En fila`;
    case "run": {
      const left = t.speed > 0 ? ` · ${showSize(t.speed)}/s · ${showTime((t.size - t.moved) / t.speed)}` : "";
      return `${showSize(t.moved)} de ${whole}${left}`;
    }
    case "pause":
      return `${showSize(t.moved)} de ${whole} · En pausa hasta reconectar`;
    case "done":
      return `${whole} · ${t.way === "out" ? "Entregado" : saved.has(t.id) ? "Guardado" : "Recibido"}`;
    case "stop":
      return "Cancelado";
    case "full":
      return t.way === "out" ? "El otro equipo no tiene espacio" : "No cabe en este equipo";
    case "bad":
      return "No se pudo enviar. Intenta de nuevo";
  }
}
async function save(t: Transfer) {
  if (!t.blob) return;
  await saveFile(t.name, t.blob);
  saved.add(t.id);
  rows.get(t.id)?.update();
  refresh();
}
const shareable = (t: Transfer) => {
  if (!t.blob || !navigator.canShare || !TOUCH) return null;
  const data = { files: [new File([t.blob], t.name, { type: t.type })] };
  return navigator.canShare(data) ? data : null;
};
const small = (name: string, run: () => void) => el("button", { type: "button", class: "quiet", onclick: run }, name);

function transferRow(t: Transfer): Row {
  const status = el("small");
  const bar = el("i");
  const actions = el("div", { class: "does" });
  const art = el("span", { class: "art" }, drawing("-20 -20 40 40", `<path d="M-13-16H6l8 8v24h-27z" fill="${colorOf(t.type)}"/><path d="M6-16v8h8z" fill="#17151f" opacity=".35"/>`, 40));
  const root = el("li", { class: "it" }, art, el("div", { class: "what" }, el("b", { title: t.name }, t.name), status, el("div", { class: "track" }, bar)), actions);
  let shown = "";
  let picture = "";
  const preview = (blob: Blob) => {
    if (picture || !/^image\/(jpeg|png|webp|gif|avif)$/.test(blob.type) || blob.size > 30e6) return;
    picture = URL.createObjectURL(blob);
    const image = el("img", { src: picture, alt: "" });
    image.addEventListener("load", () => art.replaceChildren(image));
  };
  const update = () => {
    status.textContent = statusOf(t);
    bar.style.transform = `scaleX(${t.size ? t.moved / t.size : t.state === "done" ? 1 : 0})`;
    const look = `${t.state}${saved.has(t.id)}`;
    if (look === shown) return;
    shown = look;
    root.dataset.state = t.state;
    root.dataset.way = t.way;
    if (t.blob) preview(t.blob);
    const share = t.state === "done" && t.way === "in" ? shareable(t) : null;
    actions.replaceChildren(
      ...(["wait", "run", "pause"].includes(t.state)
        ? [el("button", { type: "button", class: "icon", "aria-label": `Cancelar ${t.name}`, title: "Cancelar", onclick: () => t.peer.cancel(t) }, line("M7 7l10 10M17 7 7 17"))]
        : t.state === "done" && t.way === "in"
          ? [
              small(saved.has(t.id) ? "Otra vez" : "Guardar", () => void save(t).catch(() => toast("No se pudo guardar. Intenta de nuevo."))),
              ...(share ? [small("Compartir", () => void navigator.share(share).catch(() => undefined))] : []),
            ]
          : []),
    );
  };
  return { root, update };
}
function noteRow(note: Note): HTMLLIElement {
  const url = onlyLink(note.text);
  const copy = small("Copiar", () => void navigator.clipboard.writeText(note.text).then(() => toast("Copiado"), () => toast("Tu navegador no dejó copiar")));
  return el(
    "li",
    { class: "it note-it", "data-way": note.way, "data-state": "done" },
    el("div", { class: "what" }, el("p", {}, note.text), el("small", {}, note.way === "out" ? "Enviado" : `De ${note.peer.device.name}`)),
    el("div", { class: "does" }, copy, url && el("a", { class: "quiet", href: url, target: "_blank", rel: "noopener noreferrer" }, "Abrir")),
  );
}

let lock: WakeLockSentinel | null = null;
let locking = false;
/** A phone that turns its screen off cuts the connection. */
async function stayAwake(on: boolean) {
  if (!on) {
    void lock?.release();
    lock = null;
  } else if (!lock && !locking && document.visibilityState === "visible") {
    locking = true;
    lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
    lock?.addEventListener("release", () => (lock = null));
    locking = false;
  }
}

let drawn = 0;
function refresh() {
  if (!drawn) drawn = requestAnimationFrame(draw);
}
function draw() {
  drawn = 0;
  const online = session.online;
  const all = [...transfers.values()];
  const live = all.filter((t) => t.state === "run");
  app.dataset.state = online.length ? "on" : everMet ? "lost" : "alone";
  $("#pairing").hidden = everMet;
  $("#bridge").hidden = !everMet;
  $("#nothing").hidden = list.childElementCount > 0;
  $("#count").textContent = live.length ? `${live.length} en camino` : "";
  const lead = live.find((t) => t.moved < t.size);
  if (lead) {
    // The line shows everything going the same way, not just one file.
    const same = all.filter((t) => t.way === lead.way && ["wait", "run", "pause"].includes(t.state));
    const size = same.reduce((sum, t) => sum + t.size, 0);
    bridge.set({ way: lead.way, type: lead.type, speed: lead.speed, progress: size ? same.reduce((sum, t) => sum + t.moved, 0) / size : 0 });
  } else bridge.set(null);
  const ready = all.filter((t) => t.way === "in" && t.state === "done" && !saved.has(t.id));
  $("#save").hidden = ready.length < 2;
  $("#save span").textContent = `Guardar los ${ready.length}`;
  $("#give").textContent = pending.length ? `${pending.length} ${pending.length === 1 ? "archivo listo" : "archivos listos"}` : TOUCH ? "Elige qué enviar" : "Suelta archivos o tócame";
  $("#give-note").textContent = online.length
    ? `Llegarán a ${online.map((peer) => peer.device.name).join(" y ")}.`
    : "Fotos, videos, lo que sea. Saldrán en cuanto se conecte el otro equipo.";
  $<HTMLButtonElement>("#say-go").disabled = !online.length || !text.value.trim();
  void stayAwake(live.length > 0);
}

// ---- Connection

const ROUTES: Record<Route, string> = {
  local: "Conexión directa por tu red",
  direct: "Conexión directa por internet",
  relay: "Conexión cifrada por un servidor de paso",
};
function showEnds() {
  const peers = [...session.peers.values()];
  const online = session.online;
  const other: Device | undefined = (online[0] ?? peers[0])?.device;
  $("#me").replaceChildren(face(me.kind), el("b", {}, "Este equipo"));
  if (other) $("#them").replaceChildren(face(other.kind), el("b", {}, online.length > 1 ? `${other.name} y ${online.length - 1} más` : other.name));
}

const session = new Session(me, {
  peer(peer) {
    if (peer.online) {
      const again = met.has(peer);
      met.add(peer);
      everMet = true;
      if (pending.length) {
        for (const file of pending) peer.send(file.name, file);
        pending = [];
      }
      showEnds();
      if (!again) bridge.cheer("them");
      toast(`${again ? "De nuevo con" : "Conectado con"} ${peer.device.name}`);
    } else if (!session.online.length) {
      $("#route").textContent = "Se cortó la conexión. Al volver, los envíos siguen donde iban.";
    }
    showEnds();
    refresh();
  },
  transfer(t) {
    let row = rows.get(t.id);
    if (!row) {
      row = transferRow(t);
      rows.set(t.id, row);
      transfers.set(t.id, t);
      list.prepend(row.root);
    }
    const before = row.root.dataset.state;
    row.update();
    if (t.state === "done" && before !== "done") {
      if (t.size < 200_000) bridge.toss(t.way, t.type);
      bridge.cheer(t.way === "out" ? "them" : "me");
      if (t.way === "in" && auto) void save(t).catch(() => undefined);
      else if (t.way === "in") toast(`Llegó ${t.name}`);
    }
    refresh();
  },
  note(note) {
    list.prepend(noteRow(note));
    bridge.toss(note.way, "text/plain");
    if (note.way === "in") toast(onlyLink(note.text) ? "Llegó un enlace" : "Llegó un texto");
    refresh();
  },
});

function start() {
  room = enter(code, {
    channel(channel, connection) {
      session.attach(channel);
      const tell = () => void routeOf(connection).then((route) => {
        if (route && session.online.length) $("#route").textContent = ROUTES[route];
      });
      channel.addEventListener("open", () => [300, 3000].forEach((wait) => setTimeout(tell, wait)));
    },
    blocked() {
      if (everMet) return;
      troubled = true;
      askFor("Se encontraron, pero la red los separa", "Conecta los dos equipos al mismo wifi, o comparte internet desde el celular, y vuelve a intentarlo.");
    },
    offline() {
      if (everMet) return;
      troubled = true;
      askFor("No hay conexión para buscar equipos", "Revisa tu internet y recarga la página.");
    },
  });
}
$("#code").textContent = showCode(code);
if (!host) {
  app.dataset.join = "";
  askFor("Buscando el otro equipo", "Deja abierta la otra pantalla. Suele tardar unos segundos.");
  $("#fresh").hidden = false;
  setTimeout(() => {
    if (!everMet && !troubled) askFor("Seguimos buscando", "Revisa que la otra pantalla siga abierta y muestre este mismo código.");
  }, 25_000);
}
void init().then(() => {
  const design = { ...DEFAULT_DESIGN, ink: "#17151f", margin: 2, label: "none" as const };
  // Our own drawing: the link holds only this page's address and the code.
  $("#qr").innerHTML = toSvg(codeScene(makePaths(link, design), design, null), "qr");
});
start();
sweep();
refresh();

// ---- Controls

takeFiles((files) => {
  const online = session.online;
  if (!online.length && !everMet) {
    pending.push(...files);
    toast(files.length === 1 ? "Listo. Saldrá al conectar el otro equipo." : `${files.length} archivos listos. Saldrán al conectar.`);
  } else {
    // While reconnecting, files queue on the device we already know.
    for (const peer of online.length ? online : session.peers.values()) for (const file of files) peer.send(file.name, file);
  }
  refresh();
});
const grow = () => {
  text.style.height = "auto";
  text.style.height = `${Math.min(180, text.scrollHeight + 2)}px`;
  refresh();
};
text.addEventListener("input", grow);
text.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || TOUCH) return;
  event.preventDefault();
  $<HTMLFormElement>("#say").requestSubmit();
});
$("#say").addEventListener("submit", (event) => {
  event.preventDefault();
  const value = text.value.trim();
  const online = session.online;
  if (!value || !online.length) return;
  if (value.length > MAX_TEXT) {
    // Too long for one message: it travels as a file.
    for (const peer of online) peer.send("texto.txt", new Blob([value], { type: "text/plain" }));
  } else if (!online.map((peer) => peer.say(value)).some(Boolean)) return toast("No salió. Intenta de nuevo.");
  text.value = "";
  grow();
});
$("#copy").addEventListener("click", () => void navigator.clipboard.writeText(link).then(() => toast("Enlace copiado"), () => toast(link)));
$("#fresh").addEventListener("click", () => {
  history.replaceState(null, "", location.pathname);
  location.reload();
});
$("#enter").addEventListener("submit", (event) => {
  event.preventDefault();
  const next = readCode($<HTMLInputElement>("#other").value);
  $("#other-bad").hidden = !!next;
  if (next) go(next);
});
addEventListener("hashchange", () => {
  if (readCode(location.hash) !== code) location.reload();
});
bindToggle("auto", (on) => {
  auto = on;
  store.write("holi.drop.auto", on);
})(auto);
$("#save").addEventListener("click", async () => {
  for (const t of [...transfers.values()].filter((item) => item.way === "in" && item.state === "done" && !saved.has(item.id))) {
    await save(t).catch(() => toast(`No se pudo guardar ${t.name}`));
    // Browsers ignore downloads fired in the same instant.
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
});
document.addEventListener("visibilitychange", refresh);
addEventListener("beforeunload", (event) => {
  if (pending.length || [...transfers.values()].some((t) => ["wait", "run", "pause"].includes(t.state))) event.preventDefault();
});
addEventListener("pagehide", (event) => {
  if (!event.persisted) room.leave();
});
