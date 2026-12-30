/** The room on screen: people on the left, the chat in the middle, files on the right. */
import { LOCALE, t } from "../../lib/i18n";
import { changeOf, follow } from "../../lib/drop/note";
import { canShare } from "../../lib/drop/screen";
import { onlyLink, showSize, showTime } from "../../lib/drop/protocol";
import { isPicture, showCode, type Actions, type Line, type Person, type Room, type Shared, type Stage } from "../../lib/drop/room";
import { $, el, line as icon, toast } from "../ui";
import { avatar, colorFor } from "./avatar";
import { colorOf, paper } from "./paper";

const TOUCH = matchMedia("(pointer: coarse)").matches;
const QUICK = ["👍", "❤️", "😂", "🎉"];
const EMOJI = [..."😀😂🥹😍😎🤔😅😭😡🥳🤯😴👍👎👏🙌🙏💪👀🤝❤", ..."🔥✨🎉💯✅❌⭐🚀📸🎵☕🌮"].map((one) => (one === "❤" ? "❤️" : one));
const GROUP = 5 * 60_000;
const I = {
  reply: "M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6",
  smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.500 14.500q3.500 3.500 7 0M9 9.500h.01M15 9.500h.01",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  down: "M12 4v11M7 11l5 5 5-5M5 20h14",
  close: "M6 6l12 12M18 6 6 18",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  crown: "M4 18h16M4 15 3 7l5 4 4-6 4 6 5-4-1 8Z",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  check: "M5 12.500l4.500 4.500L19 7.500",
};
const clock = (at: number) => new Date(at).toLocaleTimeString(LOCALE, { hour: "numeric", minute: "2-digit" });
const button = (name: string, d: string, run: (event: MouseEvent) => void, extra = "") =>
  el("button", { type: "button", class: `ib ${extra}`, "aria-label": name, title: name, onclick: run }, icon(d, 20));
const copy = (text: string, said: string) =>
  void navigator.clipboard.writeText(text).then(() => toast(said), () => toast("Tu navegador no dejó copiar"));

/** Plain text with its web addresses as links. */
function rich(text: string): Node[] {
  return text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/g).map((part, at) => {
    const href = at % 2 ? onlyLink(part) : "";
    return href ? el("a", { href, target: "_blank", rel: "noopener noreferrer" }, part) : document.createTextNode(part);
  });
}

export function showRoom(room: Room, act: Actions) {
  const app = $("#room");
  const feed = $("#feed");
  const lines = $("#lines");
  const text = $<HTMLTextAreaElement>("#text");
  const rows = new Map<string, HTMLElement>();
  const cards = new Map<string, Set<() => void>>();
  let staged: { file: File; url: string }[] = [];
  let answering: Line | null = null;
  let last: { from: string; at: number } | null = null;
  let over = false;
  /** Lets go of the page when the room is left. */
  const ending = new AbortController();

  const who = (id: string): Person =>
    room.people.get(id) ?? { id, name: t("Alguien que salió"), device: "", lead: false, online: false };
  const iLead = () => who(room.me).lead;

  // ---- Reading position

  let stick = true;
  const toEnd = () => (feed.scrollTop = feed.scrollHeight);
  feed.addEventListener("scroll", () => {
    stick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
    if (stick) $("#newer").hidden = true;
  });
  new ResizeObserver(() => stick && toEnd()).observe(lines);
  new ResizeObserver(() => stick && toEnd()).observe(feed);
  $("#newer").onclick = () => {
    stick = true;
    toEnd();
  };

  // ---- Messages

  function say(...parts: (Node | string)[]) {
    last = null;
    lines.append(el("li", { class: "sys" }, el("span", {}, ...parts), el("time", {}, clock(Date.now()))));
  }
  function picture(file: Shared): HTMLElement {
    const image = el("img", { src: file.url, alt: file.name, loading: "lazy" });
    return el("button", { type: "button", class: "pic", "aria-label": t("Ver {0}", file.name), onclick: () => zoom(file) }, image);
  }
  function zoom(file: Shared) {
    const box = $<HTMLDialogElement>("#zoom");
    box.replaceChildren(
      el("img", { src: file.url, alt: file.name }),
      el("div", { class: "zoom-bar" }, el("span", {}, el("b", {}, file.name), ` ${showSize(file.size)} · ${who(file.from).name}`), button(t("Guardar"), I.down, () => act.save(file)), button(t("Cerrar"), I.close, () => box.close())),
    );
    box.showModal();
  }
  /** A place that redraws itself whenever the file changes. */
  function watch(file: Shared, holder: HTMLElement, draw: () => (Node | string)[]) {
    let shown = "";
    const update = () => {
      const look = `${file.state}${file.url ?? ""}${file.taken ?? ""}`;
      if (look !== shown) {
        shown = look;
        holder.dataset.state = file.state;
        holder.replaceChildren(...draw());
      }
      const bar = holder.querySelector<HTMLElement>(".track i");
      if (bar) bar.style.transform = `scaleX(${file.size ? file.moved / file.size : 0})`;
      const small = holder.querySelector("small");
      if (small) small.textContent = status(file);
    };
    const all = cards.get(file.id) ?? new Set();
    cards.set(file.id, all.add(update));
    update();
    return holder;
  }
  function status(file: Shared): string {
    const size = showSize(file.size);
    if (file.from === room.me) return file.taken ? `${size} · ${file.taken === 1 ? t("Lo tiene 1 persona") : t("Lo tienen {0} personas", file.taken)}` : size;
    if (file.state === "wait") return t("{0} · En fila", size);
    if (file.state === "run") return `${t("{0} de {1}", showSize(file.moved), size)}${file.speed ? ` · ${showTime((file.size - file.moved) / file.speed)}` : ""}`;
    if (file.state === "pause") return t("{0} · En pausa", t("{0} de {1}", showSize(file.moved), size));
    if (file.state === "gone") return t("{0} · Ya no está disponible", size);
    if (file.state === "full") return t("{0} · No cabe en este equipo", size);
    if (file.state === "bad") return t("{0} · Falló, intenta de nuevo", size);
    return size;
  }
  function action(file: Shared): Node | "" {
    if (file.from === room.me || file.state === "gone") return "";
    if (["wait", "run", "pause"].includes(file.state)) return button(t("Cancelar {0}", file.name), I.close, () => act.cancel(file));
    if (file.state === "done") return button(t("Guardar {0}", file.name), I.down, () => act.save(file), "ready");
    return button(t("Descargar {0}", file.name), I.down, () => act.get(file));
  }
  const attachment = (file: Shared) =>
    watch(file, el("div", { class: "att" }), () =>
      file.url && isPicture(file.type)
        ? [picture(file)]
        : [el("div", { class: "card" }, paper(file, 40), el("span", { class: "what" }, el("b", { title: file.name }, file.name), el("small"), el("span", { class: "track" }, el("i"))), action(file))],
    );

  function reactions(line: Line): Node | "" {
    const all = [...line.reactions].filter(([, ids]) => ids.size);
    if (!all.length) return "";
    return el(
      "div",
      { class: "reacts" },
      ...all.map(([emoji, ids]) =>
        el("button", { type: "button", "aria-pressed": String(ids.has(room.me)), title: [...ids].map((id) => who(id).name).join(", "), onclick: () => act.react(line, emoji) }, emoji, el("b", {}, String(ids.size))),
      ),
    );
  }
  function body(line: Line): (Node | "")[] {
    if (line.removed) return [el("p", { class: "removed" }, t("Mensaje borrado"))];
    const files = line.files.map((id) => room.files.get(id)).filter((file): file is Shared => !!file);
    const pictures = files.filter((file) => isPicture(file.type)).length;
    return [
      line.text ? el("p", { class: /^[\p{Extended_Pictographic}\u200d\ufe0f\s]{1,12}$/u.test(line.text) ? "huge" : undefined }, ...rich(line.text)) : "",
      files.length ? el("div", { class: "atts", "data-pictures": pictures > 1 ? "many" : undefined }, ...files.map(attachment)) : "",
      reactions(line),
    ];
  }
  function tools(line: Line): HTMLElement {
    return el(
      "div",
      { class: "tools" },
      ...QUICK.slice(0, 3).map((emoji) => el("button", { type: "button", class: "ib em", "aria-label": t("Reaccionar {0}", emoji), onclick: () => act.react(line, emoji) }, emoji)),
      button(t("Responder"), I.reply, () => answer(line)),
      line.text ? button(t("Copiar"), I.copy, () => copy(line.text, t("Copiado"))) : "",
      line.from === room.me ? button(t("Borrar para todos"), I.trash, () => act.remove(line)) : "",
    );
  }
  function row(line: Line): HTMLElement {
    const from = who(line.from);
    const quoted = line.reply ? room.lines.get(line.reply) : undefined;
    const first = !last || last.from !== line.from || line.at - last.at > GROUP || !!quoted;
    last = { from: line.from, at: line.at };
    const content = el("div", { class: "body" }, ...body(line));
    const made = el(
      "li",
      { class: `ln${first ? " first" : ""}${line.from === room.me ? " mine" : ""}`, tabIndex: -1 },
      quoted &&
        el("button", { type: "button", class: "quote", onclick: () => jump(quoted) }, avatar(quoted.from, 18), el("b", {}, who(quoted.from).name), el("span", {}, quoted.removed ? t("Mensaje borrado") : quoted.text || room.files.get(quoted.files[0])?.name || "")),
      first ? avatar(line.from, 42) : el("time", { class: "when" }, clock(line.at)),
      el("div", { class: "main" }, first && el("header", {}, el("b", { style: `color:${colorFor(line.from)}` }, from.name), el("time", {}, clock(line.at))), content),
      tools(line),
    );
    if (TOUCH)
      made.addEventListener("click", (event) => {
        if ((event.target as Element).closest("button, a")) return;
        const was = made.classList.contains("open");
        lines.querySelectorAll(".open").forEach((item) => item.classList.remove("open"));
        made.classList.toggle("open", !was);
      });
    return made;
  }
  function jump(line: Line) {
    const target = rows.get(line.id);
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
    target?.classList.remove("lit");
    void target?.offsetWidth;
    target?.classList.add("lit");
  }
  function message(line: Line) {
    const known = rows.get(line.id);
    if (known) {
      $(".body", known).replaceChildren(...body(line));
      if (line.removed) known.querySelector(".tools")?.remove();
      return;
    }
    const made = row(line);
    rows.set(line.id, made);
    lines.append(made);
    if (line.from === room.me) {
      stick = true;
      toEnd();
    } else if (!stick) $("#newer").hidden = false;
    if (app.dataset.tab !== "chat") app.dataset.fresh = "";
  }

  // ---- Screens

  let shared: Stage = { mine: null, sharing: [], watching: null, stream: null };
  const video = $<HTMLVideoElement>("#show-video");
  function drawStage() {
    const { mine, sharing, watching, stream } = shared;
    const row = (id: string, text: string, name: string, run: () => void, kind = "") =>
      el("li", {}, avatar(id, 28), el("span", {}, text), el("button", { type: "button", class: `btn press ${kind}`, onclick: run }, name));
    $("#screens").replaceChildren(
      ...(mine === null ? [] : [row(room.me, mine ? (mine === 1 ? t("Compartes tu pantalla. La ve 1 persona") : t("Compartes tu pantalla. La ven {0} personas", mine)) : t("Compartes tu pantalla. Nadie la está viendo"), t("Dejar de compartir"), act.share, "red")]),
      ...sharing.map((id) => row(id, t("{0} comparte su pantalla", who(id).name), watching === id ? t("Dejar de ver") : t("Ver"), () => act.watch(watching === id ? null : id), watching === id ? "plain" : "")),
    );
    $("#stage").hidden = mine === null && !sharing.length;
    $("#show").hidden = !watching;
    $("#show-wait").hidden = !!stream;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
      // Without a recent click some browsers only play it muted.
      if (stream) void video.play().catch(() => { video.muted = true; return video.play().catch(() => undefined); });
    }
    if (!watching) {
      video.muted = false;
      if (document.fullscreenElement === video) void document.exitFullscreen();
    }
    $("#share").hidden = over || !canShare() || mine !== null;
  }
  $("#share").onclick = act.share;
  $("#show-full").onclick = () => {
    const phone = video as HTMLVideoElement & { webkitEnterFullscreen?(): void };
    if (video.requestFullscreen) void video.requestFullscreen().catch(() => undefined);
    else phone.webkitEnterFullscreen?.();
  };

  // ---- Notes

  const note = $<HTMLTextAreaElement>("#note");
  /** What the box held after the last change we know about. */
  let noted = "";
  let composing = false;
  let waiting: string | null = null;
  const wrote = () => {
    if (composing) return;
    const change = changeOf(noted, note.value);
    if (!change.gone && !change.add) return;
    noted = note.value;
    act.note.write(change);
  };
  note.value = "";
  note.readOnly = false;
  note.oninput = wrote;
  note.addEventListener("compositionstart", () => (composing = true), { signal: ending.signal });
  note.addEventListener("compositionend", () => {
    composing = false;
    // Others may have written while this word was being composed.
    if (waiting !== null) {
      const own = changeOf(noted, note.value);
      const theirs = changeOf(noted, waiting);
      const moved = { ...own, at: own.at >= theirs.at + theirs.gone ? own.at + theirs.add.length - theirs.gone : Math.min(own.at, waiting.length) };
      noted = waiting;
      waiting = null;
      moved.gone = Math.min(moved.gone, noted.length - moved.at);
      act.note.write(moved);
      noted = noted.slice(0, moved.at) + moved.add + noted.slice(moved.at + moved.gone);
      note.value = noted;
      note.setSelectionRange(moved.at + moved.add.length, moved.at + moved.add.length);
    } else wrote();
  }, { signal: ending.signal });
  note.onkeydown = (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    // The browser's own undo would also take back what others wrote.
    event.preventDefault();
    if (key === "y" || event.shiftKey) act.note.redo();
    else act.note.undo();
  };
  $("#note-copy").onclick = () => copy(note.value, t("Copiado"));
  $("#note-save").onclick = () => act.note.save(note.value);
  function showNote(value: string) {
    if (app.dataset.tab !== "notes" && value !== noted) app.dataset.freshNotes = "";
    if (composing) return void (waiting = value);
    if (value === noted && value === note.value) return;
    const change = changeOf(note.value, value);
    const [from, to, top] = [note.selectionStart, note.selectionEnd, note.scrollTop];
    note.value = noted = value;
    note.setSelectionRange(follow(from, change), follow(to, change));
    note.scrollTop = top;
  }

  // ---- Files

  const listed = new Map<string, HTMLElement>();
  function drawFiles() {
    const all = [...room.files.values()].reverse();
    $("#files-none").hidden = all.length > 0;
    document.querySelectorAll("[data-files]").forEach((item) => (item.textContent = all.length ? String(all.length) : ""));
    for (const file of all.reverse()) {
      if (listed.has(file.id)) continue;
      const holder = el("li", { class: "fl" });
      listed.set(file.id, holder);
      watch(file, holder, () => [
        file.url && isPicture(file.type) ? el("button", { type: "button", class: "thumb", "aria-label": t("Ver {0}", file.name), onclick: () => zoom(file) }, el("img", { src: file.url, alt: "" })) : el("span", { class: "thumb", style: `--c:${colorOf(file.type)}` }, paper(file, 46)),
        el("span", { class: "what" }, el("b", { title: file.name }, file.name), el("small"), el("span", { class: "track" }, el("i")), el("span", { class: "by" }, avatar(file.from, 18), file.from === room.me ? t("Tú") : who(file.from).name)),
        action(file),
      ]);
      $("#files").prepend(holder);
    }
  }

  // ---- People

  function drawPeople() {
    const all = [...room.people.values()].filter((person) => person.online);
    document.querySelectorAll("[data-people]").forEach((item) => (item.textContent = String(all.length)));
    all.sort((a, b) => Number(b.lead) - Number(a.lead) || a.name.localeCompare(b.name));
    $("#people").replaceChildren(
      ...all.map((person) => {
        const mine = person.id === room.me;
        return el(
          "li",
          { class: person.away ? "away" : undefined },
          avatar(person.id, 38),
          el("span", { class: "what" }, el("b", {}, person.name, person.lead && el("i", { class: "crown", title: t("Lidera la sala") }, icon(I.crown, 16))), el("small", {}, mine ? t("Tú") : person.away ? t("Reconectando…") : person.route === "relay" ? t("{0} · por servidor de paso", person.device) : person.device)),
          iLead() && !mine && button(t("Opciones para {0}", person.name), I.more, (event) => menu(event.currentTarget as HTMLElement, person)),
        );
      }),
    );
    const me = who(room.me);
    $("#me-face").replaceChildren(avatar(me.id, 38));
    if (document.activeElement !== $("#my-name")) $<HTMLInputElement>("#my-name").value = me.name;
    $("#close").hidden = !iLead() || over;
    text.placeholder = all.length > 1 ? t("Escribe un mensaje") : t("Escribe mientras llegan los demás");
  }
  function menu(near: HTMLElement, person: Person) {
    const box = $("#menu");
    const item = (name: string, run: () => void, extra = "") => el("button", { type: "button", class: extra, onclick: () => { box.hidePopover(); run(); } }, name);
    box.replaceChildren(item(t("Pasarle el mando"), () => act.lead(person)), item(t("Sacar de la sala"), () => act.kick(person), "bad"));
    box.showPopover();
    const at = near.getBoundingClientRect();
    box.style.left = `${Math.min(at.left, innerWidth - box.offsetWidth - 12)}px`;
    box.style.top = `${Math.min(at.bottom + 6, innerHeight - box.offsetHeight - 12)}px`;
  }

  // ---- The room's details

  let open = false;
  function drawDetails() {
    $("#d-code").textContent = showCode(room.code);
    $("#d-pass").textContent = open ? room.password : "•••••••••";
    $("#d-eye").setAttribute("aria-pressed", String(open));
  }
  $("#d-eye").onclick = () => {
    open = !open;
    drawDetails();
  };
  $("#d-code-copy").onclick = () => copy(showCode(room.code), t("Código copiado"));
  $("#d-pass-copy").onclick = () => copy(room.password, t("Contraseña copiada"));
  function tick() {
    const left = Math.max(0, room.until - Date.now()) / 1000;
    $("#d-left").textContent = over ? t("Cerrada") : showTime(left);
  }
  const ticking = setInterval(tick, 5000);

  async function invite() {
    const box = $<HTMLDialogElement>("#invite");
    $("#i-code").textContent = showCode(room.code);
    $("#i-pass").textContent = room.password;
    box.showModal();
    $("#i-qr").innerHTML = await act.qr(room.link);
  }
  document.querySelectorAll<HTMLElement>("[data-invite]").forEach((item) => (item.onclick = () => void invite()));
  $("#i-link").onclick = () => copy(room.link, t("Invitación copiada"));
  $("#i-code-copy").onclick = () => copy(showCode(room.code), t("Código copiado"));
  $("#i-pass-copy").onclick = () => copy(room.password, t("Contraseña copiada"));
  document.querySelectorAll<HTMLDialogElement>("dialog").forEach((box) =>
    box.addEventListener("click", (event) => {
      if (event.target === box || (event.target as Element).closest("[data-shut]")) box.close();
    }),
  );

  // ---- Writing

  const ready = () => ($<HTMLButtonElement>("#go").disabled = over || (!text.value.trim() && !staged.length));
  const grow = () => {
    text.style.height = "auto";
    text.style.height = `${Math.min(200, text.scrollHeight)}px`;
    ready();
  };
  function answer(line: Line | null) {
    answering = line;
    $("#answering").hidden = !line;
    if (line) {
      $("#answering span").replaceChildren(`${t("Respondes a")} `, el("b", {}, who(line.from).name));
      text.focus();
    }
  }
  function drawStaged() {
    $("#staged").hidden = !staged.length;
    $("#staged").replaceChildren(
      ...staged.map((item) =>
        el("li", {}, item.url ? el("img", { src: item.url, alt: "" }) : paper(item.file, 52), el("b", { title: item.file.name }, item.file.name), el("small", {}, showSize(item.file.size)), button(t("Quitar {0}", item.file.name), I.close, () => { staged = staged.filter((other) => other !== item); URL.revokeObjectURL(item.url); drawStaged(); })),
      ),
    );
    ready();
  }
  function stage(files: File[]) {
    if (over) return;
    staged.push(...files.map((file) => ({ file, url: isPicture(file.type) ? URL.createObjectURL(file) : "" })));
    app.dataset.tab = "chat";
    drawStaged();
    text.focus();
  }
  $("#say").onsubmit = (event) => {
    event.preventDefault();
    const value = text.value.trim();
    if (over || (!value && !staged.length)) return;
    act.send(value, staged.map((item) => item.file), answering?.id);
    for (const item of staged) URL.revokeObjectURL(item.url);
    staged = [];
    text.value = "";
    answer(null);
    drawStaged();
    grow();
  };
  let told = 0;
  text.oninput = () => {
    grow();
    if (Date.now() - told > 2500 && text.value) {
      told = Date.now();
      act.typing();
    }
  };
  text.onkeydown = (event) => {
    if (event.key === "Escape") answer(null);
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || TOUCH) return;
    event.preventDefault();
    $<HTMLFormElement>("#say").requestSubmit();
  };
  $("#answer-off").onclick = () => answer(null);
  $("#emoji").replaceChildren(
    ...EMOJI.map((one) => el("button", { type: "button", onclick: () => { text.setRangeText(one, text.selectionStart, text.selectionEnd, "end"); $("#emoji").hidePopover(); text.focus(); grow(); } }, one)),
  );

  // ---- Leaving

  const nameBox = $<HTMLInputElement>("#my-name");
  nameBox.onchange = () => {
    const name = nameBox.value.trim().slice(0, 30);
    if (name) act.rename(name);
    nameBox.blur();
    drawPeople();
  };
  nameBox.onkeydown = (event) => event.key === "Enter" && nameBox.blur();
  function ask(title: string, note: string, options: [name: string, run: () => void, kind?: string][], off?: () => void) {
    const box = $<HTMLDialogElement>("#ask");
    let picked = false;
    box.onclose = () => !picked && off?.();
    $("#ask h2").textContent = title;
    $("#ask p").textContent = note;
    $("#ask .row").replaceChildren(
      ...options.map(([name, run, kind]) => el("button", { type: "button", class: `btn press ${kind ?? ""}`, onclick: () => { picked = true; box.close(); run(); } }, name)),
      el("button", { type: "button", class: "btn plain press", "data-shut": "" }, t("Cancelar")),
    );
    box.showModal();
  }
  $("#leave").onclick = () => {
    const mine = [...room.files.values()].some((file) => file.from === room.me);
    const heir = [...room.people.values()].find((person) => person.online && person.id !== room.me);
    if (over || (!iLead() && !mine)) return act.leave();
    const gone = mine ? t("Lo que compartiste dejará de estar disponible para quien no lo haya descargado.") : "";
    if (!iLead() || !heir) return ask(t("¿Salir de la sala?"), gone || t("La sala queda abierta diez minutos por si vuelves."), [[t("Salir"), act.leave, "red"]]);
    ask(t("¿Salir de la sala?"), `${t("Tú la lideras. Puedes dejar a {0} al mando.", heir.name)} ${gone}`, [[t("Dejar al mando a {0}", heir.name), () => { act.lead(heir); act.leave(); }], [t("Cerrar la sala para todos"), act.close, "red"]]);
  };
  $("#close").onclick = () => ask(t("¿Cerrar la sala para todos?"), t("Se desconecta a todas las personas y el código deja de servir. Cada quien conserva lo que ya descargó."), [[t("Cerrar sala"), act.close, "red"]]);

  document.querySelectorAll<HTMLButtonElement>("[data-go]").forEach(
    (tab) =>
      (tab.onclick = () => {
        app.dataset.tab = tab.dataset.go === app.dataset.tab && tab.hasAttribute("data-flip") ? "chat" : tab.dataset.go;
        if (app.dataset.tab === "chat") delete app.dataset.fresh;
        if (app.dataset.tab === "notes") {
          delete app.dataset.freshNotes;
          act.note.open();
          if (!TOUCH) note.focus();
        }
        if (stick) toEnd();
      }),
  );

  lines.replaceChildren();
  $("#files").replaceChildren();
  app.dataset.tab = "chat";
  app.hidden = false;
  $("#ended").hidden = true;
  $("#newer").hidden = true;
  text.disabled = false;
  text.value = "";
  answer(null);
  drawStaged();
  drawPeople();
  drawDetails();
  drawFiles();
  drawStage();
  delete app.dataset.fresh;
  delete app.dataset.freshNotes;
  $("#d-seen").hidden = room.hidden;
  $("#d-hidden").hidden = !room.hidden;
  tick();
  for (const line of room.lines.values()) message(line);
  requestAnimationFrame(toEnd);
  if (!TOUCH) text.focus();

  return {
    ask,
    stage,
    /** Puts back what was not sent. */
    unsend(words: string, files: File[], reply?: string) {
      if (!text.value) text.value = words;
      const line = reply && room.lines.get(reply);
      if (line) answer(line);
      stage(files);
      grow();
    },
    invite,
    message,
    say,
    people() {
      drawPeople();
      drawStage();
    },
    stageOf(next: Stage) {
      shared = next;
      drawStage();
    },
    note: showNote,
    noteText: () => note.value,
    details: drawDetails,
    name: (id: string) => el("b", { style: `color:${colorFor(id)}` }, who(id).name),
    file(file: Shared) {
      cards.get(file.id)?.forEach((update) => update());
      drawFiles();
    },
    unfile(id: string) {
      cards.delete(id);
      listed.get(id)?.remove();
      listed.delete(id);
      drawFiles();
    },
    typing(ids: string[]) {
      const names = ids.map((id) => who(id).name);
      $("#typing").hidden = !names.length;
      $("#typing span").textContent = names.length > 2 ? t("Varias personas escriben") : names.length > 1 ? t("{0} escriben", t("{0} y {1}", ...names)) : t("{0} escribe", names[0] ?? "");
    },
    /** The room is over, but what arrived can still be saved. */
    ended(why: string) {
      over = true;
      $("#ended").hidden = false;
      $("#ended span").textContent = why;
      text.disabled = true;
      note.readOnly = true;
      drawStage();
      ready();
      tick();
      drawPeople();
    },
    stop() {
      clearInterval(ticking);
      ending.abort();
      for (const item of staged) URL.revokeObjectURL(item.url);
      app.hidden = true;
    },
  };
}
export type View = ReturnType<typeof showRoom>;
