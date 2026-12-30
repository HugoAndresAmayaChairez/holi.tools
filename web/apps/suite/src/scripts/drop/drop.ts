/** Holi Drop: ties the network, the files and the screen together. */
import initRoom, { new_code, new_password, read_code, read_password } from "@holi/wasm-room";
import initQr from "@holi/wasm-qr-paths";
import { LANG, t } from "../../lib/i18n";
import { pathOf } from "../../lib/site";
import { saveFile } from "../../lib/files";
import { thisDevice } from "../../lib/drop/device";
import { enter, isOpen, routeOf, type End, type Net, type Ticket, type Why } from "../../lib/drop/net";
import { changeOf, Joiner, Note, type NotePart } from "../../lib/drop/note";
import { groups, newId, type FileInfo } from "../../lib/drop/protocol";
import { isPicture, type Actions, type Line, type Room, type Shared } from "../../lib/drop/room";
import { isScreenTalk, Screens } from "../../lib/drop/screen";
import { Session, type Peer, type Talk, type Transfer } from "../../lib/drop/session";
import { sweep } from "../../lib/drop/store";
import { DEFAULT_DESIGN } from "../../lib/qr/design";
import { makePaths } from "../../lib/qr/engine";
import { codeScene, toSvg } from "../../lib/qr/scene";
import { takeFiles } from "../files";
import { $, store, toast } from "../ui";
import { showGate } from "./gate";
import { showRoom, type View } from "./view";

/** Pictures up to this size are fetched on their own to show them in the chat. */
const PICTURE = 10_000_000;
/** A dropped connection is announced only if it does not come back. */
const GRACE = 12_000;
const SEAT = "holi.drop.room";
const PROGRAM = /\.(exe|msi|bat|cmd|com|scr|pif|ps1|vbs|js|jse|wsf|hta|jar|apk|app|dmg|pkg|deb|rpm|appimage|sh|command|desktop|lnk|reg|iso)$/i;
const WHY: Record<Why, () => string> = {
  taken: () => t("No hay conexión con el servidor de salas. Revisa tu internet e intenta de nuevo."),
  offline: () => t("No hay conexión con el servidor de salas. Revisa tu internet e intenta de nuevo."),
  missing: () => t("No hay una sala abierta con ese código."),
  full: () => t("La sala está llena: caben 8 equipos."),
  password: () => t("Contraseña incorrecta"),
  alone: () => t("No hay nadie conectado para dejarte entrar. Intenta cuando haya alguien."),
  hide: () => t("Ahora no se puede ocultar tu IP. Intenta más tarde o entra sin ocultarla."),
  slow: () => t("Hubo demasiados intentos. Espera unos minutos."),
};
const END: Record<End, () => string> = {
  closed: () => t("La sala se cerró. Todavía puedes guardar lo que ya descargaste."),
  expired: () => t("Se acabó el tiempo de la sala. Todavía puedes guardar lo que ya descargaste."),
  kicked: () => t("Te sacaron de la sala. Todavía puedes guardar lo que ya descargaste."),
};
/** Lets a reload go back in. It stays in this tab. */
interface Kept {
  code: string;
  password: string;
  key?: string;
  round?: number;
  hide?: boolean;
}
const keep = {
  read(): Kept | null {
    try {
      return JSON.parse(sessionStorage.getItem(SEAT) ?? "null") as Kept | null;
    } catch {
      return null;
    }
  },
  write(value: Kept | null): void {
    try {
      if (value) sessionStorage.setItem(SEAT, JSON.stringify(value));
      else sessionStorage.removeItem(SEAT);
    } catch {
      // Without storage a reload asks for the code again.
    }
  },
};

const me = thisDevice();
/** Files chosen before there was a room to share them in. */
const waiting: File[] = [];
let live: { stage(files: File[]): void; busy(): boolean } | null = null;

async function open(name: string, ticket: Omit<Ticket, "password">, secret: string): Promise<string> {
  const { code } = ticket;
  // The box itself counts: some browsers do not let the choice be stored.
  const hide = ticket.hide || $<HTMLInputElement>("#g-hide").checked;
  me.name = name || t("Invitado");
  let key = ticket.key;
  let net: Net | null = null;
  let view: View | null = null;
  let lead: number | null = null;
  let chief = "";
  let over = false;
  const began = Date.now();
  const files = new Map<string, File>();
  const takers = new Map<string, Set<string>>();
  const writing = new Map<string, number>();
  const leaving = new Map<string, number>();
  const kicked = new Set<string>();
  /** Files whose message was deleted. */
  const withdrawn = new Set<string>();
  /** Lists that are arriving in several messages. */
  const lists = new Map<string, FileInfo[]>();

  const room: Room = {
    code,
    password: secret,
    link: "",
    hidden: hide,
    until: Date.now() + (ticket.minutes ?? 60) * 60_000,
    me: me.id,
    people: new Map([[me.id, { id: me.id, name: me.name, device: me.label, lead: false, online: true }]]),
    lines: new Map(),
    files: new Map(),
  };
  const relink = () => (room.link = `${location.origin}${pathOf("drop", LANG)}#${code}.${room.password}`);
  const remember = () => keep.write({ code, password: room.password, key, round: net?.round, hide });
  relink();
  const infoOf = ({ id, name, size, type }: FileInfo): FileInfo => ({ id, name, size, type });
  const mine = () => [...room.files.values()].filter((file) => file.from === me.id && files.has(file.id)).map(infoOf);

  function people() {
    for (const person of room.people.values()) {
      const seat = person.id === me.id ? net?.seat : session.peers.get(person.id)?.seat;
      person.lead = lead !== null && seat === lead;
    }
    view?.people();
    // Numbers change when someone reconnects, so go by the person.
    const now = [...room.people.values()].find((person) => person.lead)?.id;
    if (!now || now === chief) return;
    if (chief) view?.say(...(now === me.id ? [t("Ahora lideras la sala")] : [view.name(now), ` ${t("ahora lidera la sala")}`]));
    chief = now;
  }
  /** Everything we share, for one person. */
  function list(peer: Peer) {
    const all = groups(mine());
    all.forEach((files, at) => peer.post({ t: "have", files, more: at < all.length - 1 }));
  }
  function share(from: Peer, info: FileInfo) {
    if (room.files.has(info.id) || withdrawn.has(info.id)) return;
    const file: Shared = { ...info, from: from.device.id, at: Date.now(), state: "offer", moved: 0, speed: 0 };
    room.files.set(file.id, file);
    if (isPicture(file.type) && file.size <= PICTURE) from.get(file.id);
    view?.file(file);
  }
  /** Left for good, or too long ago. */
  function gone(peer: Peer) {
    const { id } = peer.device;
    clearTimeout(leaving.get(id));
    leaving.delete(id);
    const person = room.people.get(id);
    if (!person?.online) return;
    person.online = person.away = false;
    for (const file of room.files.values())
      if (file.from === id && file.state !== "done") {
        file.state = "gone";
        view?.file(file);
      }
    screens.gone(peer);
    joiners.delete(id);
    if (!over && !kicked.has(id)) view?.say(view.name(id), ` ${t("salió de la sala")}`);
    people();
  }

  const session = new Session(me, {
    peer(peer) {
      const { id, name, label } = peer.device;
      const known = room.people.get(id);
      if (!peer.online) {
        if (over || !known?.online) return;
        known.away = true;
        clearTimeout(leaving.get(id));
        leaving.set(id, window.setTimeout(() => gone(peer), GRACE));
        return people();
      }
      clearTimeout(leaving.get(id));
      leaving.delete(id);
      room.people.set(id, { id, name, device: label, lead: false, online: true, route: known?.route });
      // Those who were here before us did not just arrive.
      const before = !ticket.minutes && Date.now() - began < 4000;
      if (!known && !before) view?.say(view.name(id), ` ${t("entró a la sala")}`);
      else if (known && !known.online) view?.say(view.name(id), ` ${t("volvió")}`);
      lists.delete(id);
      list(peer);
      screens.greet(peer);
      if (note) for (const part of note.whole()) peer.post(part);
      people();
    },
    transfer: moved,
    talk,
  });

  // ---- Screens

  const screens = new Screens(
    (say) => net!.line(say),
    () => session.online,
    (lost) => {
      drawStage();
      if (lost) toast(t("No se pudo ver la pantalla. Intenta de nuevo."));
    },
  );
  function drawStage() {
    const now = screens.watching;
    view?.stageOf({
      mine: screens.mine ? screens.viewers : null,
      sharing: [...screens.theirs.keys()],
      watching: now?.peer.device.id ?? null,
      stream: now?.stream ?? null,
    });
  }

  // ---- Notes

  let note: Note | null = null;
  let opening: Promise<Note | null> | null = null;
  const joiners = new Map<string, Joiner>();
  const openNote = () =>
    (opening ??= Note.open(
      (parts) => parts.forEach((part) => session.tell(part)),
      () => note && view?.note(note.text),
    ).then(
      (made) => (note = made),
      () => {
        opening = null;
        toast(t("No se pudieron abrir las notas. Revisa tu internet."));
        return null;
      },
    ));
  async function heard(peer: Peer, part: NotePart) {
    const id = peer.device.id;
    const joiner = joiners.get(id) ?? new Joiner();
    joiners.set(id, joiner);
    const update = joiner.add(part);
    if (update) (await openNote())?.read(update);
  }

  function talk(peer: Peer, message: Talk) {
    if (over) return;
    if (isScreenTalk(message)) {
      const before = screens.theirs.has(peer.device.id);
      screens.hear(peer, message);
      if (message.t === "show" && message.on && !before) view?.say(view.name(peer.device.id), ` ${t("comparte su pantalla")}`);
      return;
    }
    const from = peer.device.id;
    switch (message.t) {
      case "note":
        return void heard(peer, message);
      case "line": {
        if (room.lines.has(message.id)) return;
        for (const file of message.files) share(peer, file);
        const line: Line = { id: message.id, from, at: Date.now(), text: message.text, files: message.files.map((file) => file.id), reply: message.reply, reactions: new Map() };
        room.lines.set(line.id, line);
        stopTyping(from);
        return view?.message(line);
      }
      case "react": {
        const line = room.lines.get(message.id);
        if (line) react(line, message.emoji, from, message.on);
        return;
      }
      case "remove": {
        const line = room.lines.get(message.id);
        if (line?.from === from) wipe(line);
        return;
      }
      case "have": {
        const all = [...(lists.get(from) ?? []), ...message.files];
        if (message.more) return void (all.length < 20_000 && lists.set(from, all));
        lists.delete(from);
        const there = new Set(all.map((file) => file.id));
        for (const file of room.files.values()) {
          if (file.from !== from || file.state === "done") continue;
          // They came back: with the file, or without it after a reload.
          if (!there.has(file.id)) file.state = "gone";
          else if (file.state === "gone") file.state = "offer";
          view?.file(file);
        }
        for (const file of all) share(peer, file);
        return;
      }
      case "get": {
        const file = files.get(message.id);
        if (file) peer.send(message.id, room.files.get(message.id)?.name ?? file.name, file);
        else list(peer);
        return;
      }
      case "typing":
        clearTimeout(writing.get(from));
        writing.set(from, window.setTimeout(() => stopTyping(from), 4000));
        return view?.typing([...writing.keys()]);
      case "name": {
        const person = room.people.get(from);
        if (person) person.name = message.name;
        return people();
      }
      case "password":
        // Only the leader may change it.
        if (peer.seat !== lead) return;
        if (message.password === room.password) return;
        room.password = message.password;
        net?.learn(message.round);
        return changed();
      case "bye":
        peer.part();
        return gone(peer);
    }
  }
  function stopTyping(id: string) {
    clearTimeout(writing.get(id));
    if (writing.delete(id)) view?.typing([...writing.keys()]);
  }
  function react(line: Line, emoji: string, who: string, on: boolean) {
    const all = line.reactions.get(emoji) ?? new Set<string>();
    if (on) all.add(who);
    else all.delete(who);
    if (!line.reactions.has(emoji) && line.reactions.size >= 20) return;
    line.reactions.set(emoji, all);
    view?.message(line);
  }
  function wipe(line: Line) {
    line.removed = true;
    line.text = "";
    for (const id of line.files) {
      const file = room.files.get(id);
      // Nobody may take back someone else's file by naming it in their message.
      if (file && file.from !== line.from) continue;
      files.delete(id);
      withdrawn.add(id);
      // Whatever is on its way stops here, in both directions.
      for (const peer of session.peers.values()) peer.revoke(id);
      if (file && file.from !== me.id && file.state !== "done") session.peers.get(file.from)?.drop(id);
      if (file && file.state !== "done") file.state = "gone";
      if (file && line.from === me.id) {
        room.files.delete(id);
        if (file.url) URL.revokeObjectURL(file.url);
        view?.unfile(id);
      } else if (file) view?.file(file);
    }
    view?.message(line);
  }
  function changed() {
    relink();
    remember();
    view?.details();
    view?.say(t("La contraseña cambió. Las invitaciones anteriores ya no sirven."));
  }

  function moved(transfer: Transfer) {
    const file = room.files.get(transfer.id);
    if (!file) return;
    if (transfer.way === "out") {
      if (transfer.state !== "done") return;
      const all = takers.get(file.id) ?? new Set<string>();
      takers.set(file.id, all.add(transfer.peer.device.id));
      file.taken = all.size;
      return view?.file(file);
    }
    const before = file.state;
    file.moved = transfer.moved;
    file.speed = transfer.speed;
    file.state = transfer.state === "stop" ? (!withdrawn.has(file.id) && (files.has(file.id) || transfer.peer.online) ? "offer" : "gone") : transfer.state;
    if (file.state === "done" && before !== "done") {
      if (transfer.blob && isPicture(file.type)) file.url = URL.createObjectURL(transfer.blob);
      else toast(t("Llegó {0}", file.name));
    }
    view?.file(file);
    awake();
  }
  const peerOf = (file: Shared) => session.peers.get(file.from);
  const save = (file: Shared) => {
    const blob = files.get(file.id) ?? peerOf(file)?.find(file.id)?.blob;
    if (blob) void saveFile(file.name, blob).catch(() => toast(t("No se pudo guardar. Intenta de nuevo.")));
  };

  let lock: WakeLockSentinel | null = null;
  let locking = false;
  /** A phone that turns its screen off cuts the connection. */
  function awake() {
    const busy = [...room.files.values()].some((file) => file.state === "run");
    if (!busy) {
      void lock?.release();
      lock = null;
    } else if (!lock && !locking && document.visibilityState === "visible") {
      locking = true;
      void navigator.wakeLock
        ?.request("screen")
        .then((got) => {
          lock = got;
          got.addEventListener("release", () => (lock = null));
        })
        .catch(() => undefined)
        .finally(() => (locking = false));
    }
  }

  /** Photos often carry the place where they were taken. `sure` when it is not in the copy. */
  async function clean(file: File): Promise<{ file: File; sure: boolean }> {
    // Some systems do not say that a HEIC or a TIFF is a picture. Drawings and GIF do not carry a place.
    const photo = /^image\/(?!svg|gif|bmp|x-icon|vnd\.microsoft\.icon)/.test(file.type) || /\.(jpe?g|png|webp|hei[cf]|avif|tiff?|dng|cr[23]|nef|arw|orf|rw2|raf|jxl)$/i.test(file.name);
    if (!photo || !$<HTMLInputElement>("#strip").checked) return { file, sure: true };
    if (file.size > 60_000_000) return { file, sure: false };
    const { inspect } = await import("../../lib/metadata/inspect");
    const report = await inspect(file);
    if (!report.clean || report.left.some((entry) => entry.group === "place")) return { file, sure: false };
    return { file: new File([report.clean], file.name, { type: file.type }), sure: true };
  }
  /** Asks before sharing photos we could not check. */
  const allowed = (unsure: File[]) =>
    new Promise<boolean>((resolve) => {
      if (!unsure.length) return resolve(true);
      const title = unsure.length > 1 ? t("¿Compartir {0} fotos sin revisar?", unsure.length) : t("¿Compartir {0} sin revisar?", unsure[0].name);
      view!.ask(title, t("No pudimos comprobar que ya no lleve la ubicación donde se tomó. Quien la reciba podría verla."), [[t("Compartir de todos modos"), () => resolve(true), "red"]], () => resolve(false));
    });

  const act: Actions = {
    async send(text, chosen, reply) {
      const checked = await Promise.all(chosen.map(clean));
      if (over) return;
      if (!(await allowed(checked.filter((one) => !one.sure).map((one) => one.file)))) return view?.unsend(text, chosen, reply);
      if (over) return;
      const infos = checked.map(({ file }) => {
        const id = newId();
        files.set(id, file);
        const shared: Shared = { id, from: me.id, name: file.name, size: file.size, type: file.type, at: Date.now(), state: "done", moved: file.size, speed: 0, url: isPicture(file.type) ? URL.createObjectURL(file) : undefined };
        room.files.set(id, shared);
        return infoOf(shared);
      });
      // The words go with the first files.
      groups(infos).forEach((part, at) => {
        const line: Line = { id: newId(), from: me.id, at: Date.now(), text: at ? "" : text, files: part.map((info) => info.id), reply: at ? undefined : reply, reactions: new Map() };
        room.lines.set(line.id, line);
        session.tell({ t: "line", id: line.id, text: line.text, files: part, reply: line.reply });
        view?.message(line);
        for (const id of line.files) view?.file(room.files.get(id)!);
      });
    },
    react(line, emoji) {
      const on = !line.reactions.get(emoji)?.has(me.id);
      react(line, emoji, me.id, on);
      session.tell({ t: "react", id: line.id, emoji, on });
    },
    remove(line) {
      session.tell({ t: "remove", id: line.id });
      wipe(line);
    },
    typing: () => session.tell({ t: "typing" }),
    get(file) {
      const peer = peerOf(file);
      if (!peer) return;
      file.state = "wait";
      file.moved = 0;
      view?.file(file);
      peer.get(file.id);
    },
    cancel(file) {
      peerOf(file)?.drop(file.id);
      file.state = "offer";
      view?.file(file);
    },
    save(file) {
      if (file.from === me.id || !PROGRAM.test(file.name)) return save(file);
      view?.ask(t("¿Guardar {0}?", file.name), t("Es un programa y puede cambiar cosas en tu equipo. Ábrelo solo si confías en quien lo mandó."), [[t("Guardar de todos modos"), () => save(file), "red"]]);
    },
    rename(next) {
      me.name = next;
      room.people.get(me.id)!.name = next;
      store.write("holi.drop.name", next);
      session.tell({ t: "name", name: next });
      people();
    },
    kick(person) {
      const peer = session.peers.get(person.id);
      if (!peer || !net) return;
      if (!net.kick(peer.seat)) return toast(t("No hay conexión con el servidor de salas. Revisa tu internet e intenta de nuevo."));
      kicked.add(person.id);
      peer.part();
      view?.say(t("Sacaste a {0}", person.name));
      gone(peer);
      // Whoever left knows the old one.
      room.password = new_password();
      session.tell({ t: "password", password: room.password, round: net.round });
      changed();
    },
    lead(person) {
      const peer = session.peers.get(person.id);
      if (peer) net?.lead(peer.seat);
    },
    close: () => net?.close(),
    share() {
      if (screens.mine) return screens.stop();
      // Closing the browser's dialog is not a failure.
      screens.start().catch((error: DOMException) => error.name !== "NotAllowedError" && toast(t("Tu navegador no pudo compartir la pantalla.")));
    },
    watch(id) {
      const peer = id && session.peers.get(id);
      if (peer) screens.watch(peer);
      else screens.unwatch();
    },
    note: {
      open: () => void openNote(),
      write(change) {
        if (note) return note.write(change);
        // Typed before the notes finished loading.
        void openNote().then((made) => made && view && made.write(changeOf(made.text, view.noteText())));
      },
      undo: () => note?.undo(),
      redo: () => note?.redo(),
      save: (text) => void saveFile(`${t("notas")}-${code}.txt`, new Blob([text], { type: "text/plain" })).catch(() => toast(t("No se pudo guardar. Intenta de nuevo."))),
    },
    leave() {
      screens.end();
      session.tell({ t: "bye" });
      keep.write(null);
      // The goodbye needs a moment to go out.
      setTimeout(() => net?.leave(), 300);
      over = true;
      live = null;
      for (const file of room.files.values()) if (file.url) URL.revokeObjectURL(file.url);
      view?.stop();
      gate.show();
    },
    async qr(link) {
      await initQr();
      const design = { ...DEFAULT_DESIGN, ink: "#17151f", margin: 2, label: "none" as const };
      return toSvg(codeScene(makePaths(link, design), design, null), "qr");
    },
  };

  const result = await enter(
    { ...ticket, hide, password: () => room.password },
    {
      channel(channel, seat, connection, since) {
        session.attach(channel, seat, since);
        const tell = async () => {
          const route = await routeOf(connection);
          const peer = [...session.peers.values()].find((one) => one.seat === seat);
          const person = peer && room.people.get(peer.device.id);
          if (!route || !person || person.route === route) return;
          person.route = route;
          people();
        };
        channel.addEventListener("open", () => [300, 3000].forEach((wait) => setTimeout(() => void tell(), wait)));
      },
      stale() {
        view?.say(t("Sacaron a alguien mientras no tenías conexión y la contraseña cambió. Pide una invitación nueva."));
      },
      kicked(seat) {
        const peer = [...session.peers.values()].find((one) => one.seat === seat);
        if (!peer || kicked.has(peer.device.id)) return;
        kicked.add(peer.device.id);
        peer.part();
        view?.say(t("Sacaron a {0} de la sala", peer.device.name));
        gone(peer);
      },
      lead(seat, fresh) {
        lead = seat;
        if (fresh) {
          key = fresh;
          remember();
        }
        people();
      },
      until(time) {
        room.until = time;
      },
      end(why) {
        screens.end();
        over = true;
        keep.write(null);
        for (const timer of leaving.values()) clearTimeout(timer);
        for (const person of room.people.values()) if (person.id !== me.id) person.online = false;
        for (const file of room.files.values())
          if (file.from !== me.id && file.state !== "done") {
            file.state = "gone";
            view?.file(file);
          }
        view?.ended(END[why]());
      },
    },
  );
  if ("why" in result) return result.why;
  net = result.net;
  remember();
  view = showRoom(room, act);
  view.say(ticket.minutes ? t("Creaste la sala. Comparte la invitación para que entren.") : t("Entraste a la sala"));
  people();
  drawStage();
  if (note) view.note((note as Note).text);
  live = { stage: view.stage, busy: () => !over && (files.size > 0 || [...room.files.values()].some((file) => file.state === "run")) };
  gate.hide();
  if (waiting.length) view.stage(waiting.splice(0));
  $("#g-files").hidden = true;
  return "";
}

const newKey = () => newId() + newId();
const gate = showGate(
  {
    async create(name, minutes) {
      await initRoom();
      for (let tries = 0; tries < 3; tries++) {
        const why = await open(name, { code: new_code(), key: newKey(), minutes }, new_password());
        if (why !== "taken") return why && WHY[why as Why]();
      }
      return WHY.offline();
    },
    async exists(code) {
      const there = await isOpen(code);
      return there ? "" : WHY[there === null ? "offline" : "missing"]();
    },
    async join(name, code, password) {
      await initRoom();
      const why = await open(name, { code }, read_password(password));
      return why && WHY[why as Why]();
    },
    read(text) {
      const part = text.slice(text.lastIndexOf("#") + 1);
      const dot = part.indexOf(".");
      const code = dot < 0 ? part : part.slice(0, dot);
      let password = dot < 0 ? "" : part.slice(dot + 1);
      try {
        password = decodeURIComponent(password);
      } catch {
        // Typed by hand: it is already plain.
      }
      return { code: read_code(code), password: password && read_password(password) };
    },
  },
  me.id,
  me.name,
);

takeFiles((files) => {
  if (live) live.stage(files);
  else {
    waiting.push(...files);
    const note = $("#g-files");
    note.textContent = waiting.length > 1 ? t("{0} archivos listos para compartir cuando abras la sala.", waiting.length) : t("«{0}» está listo para compartir cuando abras la sala.", waiting[0].name);
    note.hidden = false;
  }
});
addEventListener("beforeunload", (event) => live?.busy() && event.preventDefault());
sweep();

void initRoom().then(async () => {
  const hash = location.hash.slice(1);
  // The address must not keep the password in sight or in the history.
  if (hash) history.replaceState(null, "", location.pathname);
  const kept = keep.read();
  if (!hash && kept) {
    const why = await open(store.read<string>("holi.drop.name") ?? me.name, { code: kept.code, key: kept.key, round: kept.round, hide: kept.hide, again: true }, kept.password);
    if (!why) return;
    keep.write(null);
  }
  gate.ready();
  if (hash) gate.open(hash);
});
