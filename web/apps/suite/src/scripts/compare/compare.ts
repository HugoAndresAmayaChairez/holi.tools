import type { Block, Notice } from "../../lib/compare/blocks";
import { bits, changes, compare, type Change, type Row, type Rules } from "../../lib/compare/diff";
import { openPaper, PaperTrouble, type Opened, type Trouble } from "../../lib/compare/open";
import { countWords, fromText, settleMargins } from "../../lib/compare/blocks";
import { inOrder } from "../../lib/compare/order";
import { fileName, saveFile } from "../../lib/files";
import { count, LOCALE, t } from "../../lib/i18n";
import { takeFiles } from "../files";
import { $, bindSeg, bindToggle, el, line, store, toast, typing, work } from "../ui";

type Side = "a" | "b";
const SIDES: Side[] = ["a", "b"];
const papers: Record<Side, (Opened & { pasted?: string }) | null> = { a: null, b: null };
/** Only the last file asked for on each side counts. */
const turns: Record<Side, number> = { a: 0, b: 0 };
const busy: Record<Side, boolean> = { a: false, b: false };

const app = $("#app");
const paper = $("#paper");
const small = matchMedia("(max-width: 760px)");
const saved = store.read<{ view: "two" | "one"; only: boolean }>("holi.compare");
let view: "two" | "one" = saved?.view === "one" ? "one" : "two";
let only = saved?.only === true;
const rules: Rules = {};
let rows: Row[] = [];
let list: Change[] = [];
let filter: "all" | "figures" = "all";
let now = -1;
let seen = new Set<number>();
let whole = new Set<number>();
const number = new Intl.NumberFormat(LOCALE);
const other = (side: Side): Side => (side === "a" ? "b" : "a");

/* ---------- opening ---------- */
const TROUBLE: Record<Exclude<Trouble, "locked" | "password">, () => string> = {
  "old-word": () => t("Ese archivo es de un Word antiguo o tiene contraseña. Ábrelo en Word y guárdalo como .docx sin contraseña."),
  kind: () => t("Ese tipo de archivo no se puede comparar. Usa Word (.docx), PDF, LibreOffice (.odt), texto o una foto."),
  empty: () => t("No encontramos texto en ese archivo."),
  broken: () => t("No pudimos abrir ese archivo. Puede estar dañado."),
};

async function load(side: Side, file: File): Promise<void> {
  const mine = ++turns[side];
  const stale = () => mine !== turns[side];
  busy[side] = true;
  drawSlots();
  const slot = $(`.slot[data-side="${side}"] [data-file]`);
  const say = (text: string) => {
    if (stale()) return;
    slot.textContent = text;
    $(`[data-name="${side}"]`).textContent = text;
  };
  say(t("Preparando…"));
  let password: string | undefined;
  for (;;) {
    try {
      const made = await openPaper(file, {
        password,
        stopped: stale,
        progress: (step, done, total) => say(t(step === "scan" ? "Leyendo página escaneada {0} de {1}" : "Leyendo página {0} de {1}", done, total)),
      });
      if (stale()) return;
      papers[side] = made;
      break;
    } catch (error) {
      if (stale()) return;
      const why = error instanceof PaperTrouble ? error.why : "broken";
      if (why === "locked" || why === "password") {
        const key = await ask({ title: t("«{0}» tiene contraseña", file.name), note: why === "locked" ? t("Escríbela para abrirlo aquí. No se guarda.") : t("Esa contraseña no es. Intenta de nuevo."), label: t("Contraseña del archivo"), go: t("Abrir"), secret: true });
        if (stale()) return;
        if (!key) break;
        password = key;
        continue;
      }
      if (!(error instanceof PaperTrouble)) console.error(error);
      toast(TROUBLE[why]());
      break;
    }
  }
  busy[side] = false;
  refresh();
}

/** Where files that were not meant for one side go. */
function add(files: File[], wanted?: Side): void {
  if (files.length > 1) {
    if (files.length > 2) toast(t("Tomamos las dos primeras. Se comparan dos versiones a la vez."));
    const [first, second] = inOrder(files.slice(0, 2));
    void load("a", first);
    void load("b", second);
    return;
  }
  const free = SIDES.find((side) => !papers[side] && !busy[side]);
  void load(wanted ?? free ?? "b", files[0]);
}

let target: Side | undefined;
addEventListener("drop", (event) => {
  const on = (event.target as Element | null)?.closest?.<HTMLElement>("[data-side]")?.dataset.side as Side | undefined;
  const box = paper.getBoundingClientRect();
  // Over an open comparison, each half replaces its version.
  target = on ?? (papers.a && papers.b && view === "two" && box.width && !small.matches ? (event.clientX < box.left + box.width / 2 ? "a" : "b") : undefined);
}, { capture: true });
takeFiles((files) => {
  add(files, target);
  target = undefined;
});
for (const input of document.querySelectorAll<HTMLInputElement>("[data-pick]"))
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length) add(files, input.dataset.pick as Side);
  });

/* ---------- pasted text and passwords ---------- */
const dialog = $<HTMLDialogElement>("#ask");
interface Question {
  title: string;
  note: string;
  label: string;
  go: string;
  secret?: boolean;
  value?: string;
}
let answer: ((value: string | null) => void) | null = null;
function ask({ title, note, label, go, secret = false, value = "" }: Question): Promise<string | null> {
  answer?.(null);
  const [text, key] = [$<HTMLTextAreaElement>("#ask-text"), $<HTMLInputElement>("#ask-key")];
  $("#ask-title").textContent = title;
  $("#ask-note").textContent = note;
  $("#ask-note").hidden = !note;
  $("#ask-label").textContent = label;
  $("#ask-go").textContent = go;
  text.hidden = secret;
  key.hidden = !secret;
  text.value = secret ? "" : value;
  key.value = "";
  if (!dialog.open) dialog.showModal();
  (secret ? key : text).focus();
  return new Promise((resolve) => {
    answer = (result) => {
      answer = null;
      key.value = "";
      resolve(result);
    };
  });
}
$("#ask-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const secret = $<HTMLTextAreaElement>("#ask-text").hidden;
  const value = $<HTMLInputElement>(secret ? "#ask-key" : "#ask-text").value;
  const reply = answer;
  dialog.close();
  reply?.(value);
});
$("#ask-cancel").addEventListener("click", () => dialog.close());
// Closing always runs after a reply was given, so this only answers when there was none.
dialog.addEventListener("close", () => queueMicrotask(() => !dialog.open && answer?.(null)));

function usePasted(side: Side, text: string): void {
  const blocks = fromText(text);
  const words = countWords(blocks);
  if (!words) return toast(t("No encontramos texto en ese archivo."));
  turns[side]++;
  busy[side] = false;
  papers[side] = { name: t(side === "a" ? "Texto anterior" : "Texto nuevo"), kind: "text", blocks, words, notices: [], source: null, pasted: text };
  refresh();
}
async function pasteInto(side: Side): Promise<void> {
  const text = await ask({ title: t(side === "a" ? "Versión anterior" : "Versión nueva"), note: "", label: t("Pega aquí el texto"), go: t("Usar este texto"), value: papers[side]?.pasted });
  if (text?.trim()) usePasted(side, text);
}
for (const button of document.querySelectorAll<HTMLElement>("[data-paste]")) button.addEventListener("click", () => void pasteInto(button.dataset.paste as Side));
for (const button of document.querySelectorAll<HTMLElement>("[data-change]"))
  button.addEventListener("click", () => {
    const side = button.dataset.change as Side;
    if (papers[side]?.pasted !== undefined) void pasteInto(side);
    else $<HTMLInputElement>(`[data-pick="${side}"]`).click();
  });
addEventListener("paste", (event) => {
  if (typing(event.target) || dialog.open || event.clipboardData?.files.length) return;
  const text = event.clipboardData?.getData("text/plain") ?? "";
  const free = SIDES.find((side) => !papers[side] && !busy[side]);
  if (text.trim() && free) usePasted(free, text);
});
$("#swap").addEventListener("click", () => {
  if (busy.a || busy.b) return;
  [papers.a, papers.b] = [papers.b, papers.a];
  for (const side of SIDES) {
    const one = papers[side];
    if (one?.pasted !== undefined) one.name = t(side === "a" ? "Texto anterior" : "Texto nuevo");
  }
  refresh();
});

/* ---------- what is on screen ---------- */
function drawSlots(): void {
  for (const side of SIDES) {
    const one = papers[side];
    const slot = $(`.slot[data-side="${side}"]`);
    slot.classList.toggle("full", !!one && !busy[side]);
    slot.classList.toggle("wait", busy[side]);
    if (!busy[side]) $("[data-file]", slot).textContent = one ? `${one.name} · ${count(one.words, "{0} palabra", "{0} palabras")}` : t("Word, PDF, texto o una foto");
  }
  const alone = !!papers.a !== !!papers.b && !busy.a && !busy.b;
  $("#next").textContent = alone ? t("Ahora abre la otra versión.") : "";
}
function refresh(): void {
  drawSlots();
  const { a, b } = papers;
  for (const side of SIDES) if (papers[side] && !busy[side]) $(`[data-name="${side}"]`).textContent = papers[side]!.name;
  if (!a || !b || busy.a || busy.b) return;
  const first = $("#result").hidden;
  app.classList.add("ready");
  $("#start").hidden = true;
  $("#left").hidden = $("#right").hidden = $("#result").hidden = false;
  run();
  if (first) $("#total").focus({ preventScroll: true });
}

function run(): void {
  const { a, b } = papers;
  if (!a || !b) return;
  // A Word file knows its headers, and its text has to stay as it is to save it.
  if (!a.source) a.blocks = settleMargins(a.blocks, b.blocks);
  if (!b.source) b.blocks = settleMargins(b.blocks, a.blocks);
  rules.noAccents = [a, b].some(({ notices }) => notices.includes("scanned"));
  rows = compare(a.blocks, b.blocks, rules);
  list = changes(rows, a.blocks, b.blocks);
  seen = new Set();
  whole = new Set();
  now = -1;
  drawSummary(a, b);
  drawList();
  drawPaper();
  paper.scrollTop = 0;
}

const NOTICE: Record<Notice, (name: string) => string> = {
  tracked: (name) => t("«{0}» trae cambios sin aceptar. Los leímos como aceptados.", name),
  comments: (name) => t("«{0}» trae comentarios. No se comparan.", name),
  scanned: (name) => t("«{0}» es un escaneo. Puede haber letras mal leídas, así que no contamos los acentos. Revisa lo importante en el original.", name),
  blank: (name) => t("«{0}» tiene páginas en las que no encontramos texto.", name),
};
function drawSummary(a: Opened, b: Opened): void {
  const sum = (kind: Change["kind"]) => list.filter((one) => one.kind === kind).length;
  const [swap, plus, minus, move] = (["swap", "add", "del", "move"] as const).map(sum);
  const ignoring = rules.noCase || rules.noMarks;
  $("#total").textContent = list.length ? count(list.length, "{0} cambio", "{0} cambios") : t("Son iguales");
  $("#counts").textContent = list.length
    ? [
        swap && count(swap, "{0} cambiado", "{0} cambiados"),
        plus && count(plus, "{0} agregado", "{0} agregados"),
        minus && count(minus, "{0} quitado", "{0} quitados"),
        move && count(move, "{0} movido", "{0} movidos"),
      ].filter(Boolean).join(", ")
    : ignoring ? t("No hay diferencias con lo que elegiste ignorar.") : t("No hay diferencias en el texto.");
  const renumbered = rows.filter((row) => row.number && row.kind === "same").length;
  $("#numbers").hidden = !renumbered;
  $("#numbers").textContent = count(renumbered, "{0} párrafo solo cambió de número", "{0} párrafos solo cambiaron de número");
  const figures = list.filter((one) => one.figure).length;
  $("#filter").hidden = !list.length;
  $('#filter button[value="all"]').textContent = t("Todos {0}", number.format(list.length));
  $('#filter button[value="figures"]').textContent = t("Cifras y fechas {0}", number.format(figures));
  $("#notices").replaceChildren(
    ...[a, b].flatMap(({ name, notices }) => notices.map((notice) => el("p", { class: "note warn" }, NOTICE[notice](name)))),
    el("p", { class: "note" }, t("Compara el texto. No revisa el diseño, las imágenes ni las firmas.")),
  );
  $("#word-note").textContent = b.source ? t("Conserva el diseño de tu versión nueva. En Word puedes aceptar o rechazar cada cambio.") : t("Lleva el texto sin el diseño. En Word puedes aceptar o rechazar cada cambio.");
}

const shown = (): Change[] => (filter === "figures" ? list.filter((one) => one.figure) : list);
const ICONS: Record<Change["kind"], string> = { swap: "M5 9h13M14.500 5.500 18 9l-3.500 3.500M19 15H6", add: "M12 5v14M5 12h14", del: "M5 12h14", move: "M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4" };
const NAMES = { swap: "Cambiado", add: "Agregado", del: "Quitado", move: "Movido" } as const;
const cut = (text: string, most: number) => {
  const flat = text.replace(/\s+/g, " ");
  return flat.length > most ? `${flat.slice(0, most).replace(/\s\S*$/, "")}…` : flat;
};
/** The clause a change is in: its number and how it starts. */
function placeOf({ row, kind }: Change): string {
  const { a, b } = rows[row];
  const blocks = kind === "del" && !b.length ? papers.a!.blocks : papers.b!.blocks;
  const block = blocks[(b.length ? b : a)[0]];
  if (block.margin) return t("Encabezado o pie de página");
  const start = /^[^.:\n\t]{2,40}(?=[.:]\s)/.exec(block.text)?.[0] ?? cut(block.text, 34);
  return `${block.label === "•" ? "" : block.label} ${start}`.trim();
}
function drawList(): void {
  const some = shown();
  $("#no-figures").hidden = !(filter === "figures" && list.length && !some.length);
  $("#changes").replaceChildren(
    ...some.map((change) => {
      const { id, kind, before, after } = change;
      return el("button", { type: "button", class: `one ${kind}`, "data-id": id, "aria-current": String(now >= 0 && some[now]?.id === id), onclick: () => go(some.findIndex((one) => one.id === id)) },
        el("i", { title: t(NAMES[kind]) }, line(ICONS[kind], 18)),
        el("span", {},
          el("span", { class: "sr" }, `${t(NAMES[kind])}: `),
          before && el("del", {}, cut(before, kind === "swap" ? 60 : 110)),
          before && after && " ",
          after && el(kind === "move" ? "b" : "ins", {}, cut(after, kind === "swap" ? 60 : 110)),
          el("small", {}, placeOf(change))),
      );
    }),
  );
  drawWalk();
}
function drawWalk(): void {
  const some = shown();
  $("#walk").hidden = !some.length;
  $("#place").textContent = now < 0 ? count(some.length, "{0} cambio", "{0} cambios") : t("Cambio {0} de {1}", number.format(now + 1), number.format(some.length));
}

/* ---------- the text ---------- */
/** Text with the columns of a table kept apart. */
const pieces = (text: string): (Node | string)[] => text.split("\t").flatMap((bit, at) => (at ? [el("i", { class: "tab" }, "\t"), bit] : [bit]));
const last: Record<Side, number> = { a: 0, b: 0 };
function cell(row: Row, side: "a" | "b" | "both"): HTMLElement {
  const own: Side = side === "a" || (side === "both" && !row.b.length) ? "a" : "b";
  const blocks = papers[own]!.blocks;
  const some = row[own].map((at) => blocks[at]);
  const box = el("div", { class: `cell ${own}` });
  if (!some.length) return box;
  if (row.twin !== undefined)
    box.append(el("button", { type: "button", class: "tag", onclick: () => show(rowAt(row.twin!)) }, t(row.kind === "del" ? "Movido a otro lugar" : "Movido, estaba en otro lugar"), el("u", {}, t("Ver dónde"))));
  if (some[0].margin) box.append(el("small", { class: "where" }, t("Encabezado o pie de página")));
  const { page } = some[0];
  if (page && page !== last[own]) box.append(el("small", { class: "where", title: t("Página {0} del archivo", page) }, t("pág. {0}", page)));
  if (page) last[own] = page;
  let at = 0;
  let turn = 0;
  let next = 0;
  let p!: HTMLElement;
  const open = () => {
    const block = some[turn];
    p = el("p", { class: block.title ? "title" : undefined });
    if (block.label) p.append(label(row, block, own, turn));
    box.append(p);
    next = at + block.text.length + 1;
    turn++;
  };
  open();
  for (const { op, text, span } of bits(row, papers.a!.blocks, papers.b!.blocks, side)) {
    // What was removed has no place in the new text.
    const counts = !(op === "-" && own === "b");
    for (let rest = text; rest; ) {
      if (counts && at >= next && turn < some.length) open();
      const part = counts && turn < some.length ? rest.slice(0, next - at) : rest;
      rest = rest.slice(part.length);
      if (counts) at += part.length;
      if (op === "=") p.append(...pieces(part));
      else {
        const words = part.trimEnd();
        if (words) p.append(el(op === "-" ? "del" : "ins", { "data-n": span }, ...pieces(words)));
        p.append(part.slice(words.length));
      }
    }
  }
  return box;
}
function label(row: Row, block: Block, own: Side, turn: number): HTMLElement {
  const changed = row.number && !turn;
  const before = changed && papers.a!.blocks[row.a[0]].label;
  return el("span", { class: changed ? "label new" : "label", title: changed && own === "b" ? t("Cambió de número, antes {0}", before || t("sin número")) : undefined }, `${block.label} `);
}
const quietRow = (row: Row) => row.kind === "same";
function drawRow(at: number): HTMLElement {
  const row = rows[at];
  const one = view === "one" || small.matches;
  return el("div", { class: "row", "data-row": at, "data-kind": row.twin !== undefined ? "move" : row.kind }, ...(one ? [cell(row, "both")] : [cell(row, "a"), cell(row, "b")]));
}
function drawPaper(): void {
  last.a = last.b = 0;
  app.dataset.view = small.matches ? "one" : view;
  const out: HTMLElement[] = [];
  for (let at = 0; at < rows.length; at++) {
    if (!only || !list.length || !quietRow(rows[at]) || whole.has(at)) {
      out.push(drawRow(at));
      continue;
    }
    let to = at;
    while (to < rows.length && quietRow(rows[to]) && !whole.has(to)) to++;
    const [from, amount] = [at, to - at];
    out.push(el("button", { type: "button", class: "fold", onclick: () => {
      const keep = paper.scrollTop;
      for (let row = from; row < from + amount; row++) whole.add(row);
      drawPaper();
      paper.scrollTop = keep;
      rowAt(from)?.querySelector<HTMLElement>("p")?.scrollIntoView({ block: "nearest" });
    } }, count(amount, "{0} párrafo igual", "{0} párrafos iguales")));
    at = to - 1;
  }
  paper.replaceChildren(...out);
  mark();
}
const rowAt = (row: number) => paper.querySelector<HTMLElement>(`[data-row="${row}"]`);
function show(row: HTMLElement | null): void {
  if (!row) return;
  // Rows far away have an estimated height until they are near: a second look lands exactly.
  row.scrollIntoView({ block: "center" });
  requestAnimationFrame(() => row.scrollIntoView({ block: "center" }));
  row.classList.remove("ping");
  void row.offsetWidth;
  row.classList.add("ping");
}
/** Point at the change that is being looked at. */
function mark(): HTMLElement | null {
  paper.querySelectorAll(".now").forEach((one) => one.classList.remove("now"));
  const change = shown()[now];
  if (!change) return null;
  const row = rowAt(change.row);
  if (!row) return null;
  const parts = [...row.querySelectorAll<HTMLElement>("[data-n]")].filter(({ dataset }) => Number(dataset.n) === change.span || (change.kind === "swap" && Number(dataset.n) === change.span + 1));
  const inside = change.kind !== "move" && rows[change.row].kind === "edit";
  (inside ? parts : [row]).forEach((one) => one.classList.add("now"));
  return inside ? (parts[0] ?? row) : row;
}
function go(to: number, focus = false): void {
  const some = shown();
  if (!some.length) return;
  now = (to + some.length) % some.length;
  seen.add(some[now].id);
  for (const button of document.querySelectorAll<HTMLElement>("#changes .one")) {
    const id = Number(button.dataset.id);
    const current = id === some[now].id;
    button.setAttribute("aria-current", String(current));
    button.classList.toggle("seen", seen.has(id));
    if (current && !small.matches) button.scrollIntoView({ block: "nearest" });
  }
  const place = mark();
  place?.scrollIntoView({ block: "center" });
  requestAnimationFrame(() => {
    place?.scrollIntoView({ block: "center" });
    if (small.matches) paper.scrollIntoView({ block: "center" });
  });
  if (focus) paper.focus({ preventScroll: true });
  drawWalk();
}
$("#prev").addEventListener("click", () => go(now < 0 ? -1 : now - 1));
$("#forward").addEventListener("click", () => go(now + 1));
addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || dialog.open || $("#result").hidden || !$("#tools-menu").hidden) return;
  const key = event.key.toLowerCase();
  if (key === "n") go(now + 1);
  else if (key === "p") go(now < 0 ? -1 : now - 1);
});

/* ---------- options ---------- */
const keep = () => store.write("holi.compare", { view, only });
bindSeg("view", (value) => {
  view = value as typeof view;
  keep();
  drawPaper();
}).set(view);
bindToggle("only", (on) => {
  only = on;
  whole.clear();
  keep();
  drawPaper();
})(only);
bindToggle("no-case", (on) => { rules.noCase = on; run(); });
bindToggle("no-marks", (on) => { rules.noMarks = on; run(); });
bindSeg("filter", (value) => {
  filter = value as typeof filter;
  now = -1;
  drawList();
  mark();
});
small.addEventListener("change", () => papers.a && papers.b && drawPaper());

/* ---------- saving ---------- */
const nameFor = () => fileName(`${papers.b!.name.replace(/\.[^.]+$/, "")} ${t("comparacion")}`, t("comparacion"));
$<HTMLButtonElement>("#pdf").addEventListener("click", (event) =>
  void work(event.currentTarget as HTMLButtonElement, t("Listo"), async () => {
    const { a, b } = papers;
    const { makeReport } = await import("../../lib/compare/report");
    await saveFile(`${nameFor()}.pdf`, await makeReport({ a: a!, b: b!, rows, list, only: only && list.length > 0 }));
  }),
);
$<HTMLButtonElement>("#word").addEventListener("click", (event) =>
  void work(event.currentTarget as HTMLButtonElement, t("Listo"), async () => {
    const { a, b } = papers;
    const { trackedWord } = await import("../../lib/compare/word");
    // The file has every difference, also the ones left out on screen.
    const made = trackedWord(a!.blocks, b!.blocks, compare(a!.blocks, b!.blocks), b!.source);
    await saveFile(`${nameFor()}.docx`, new Blob([made as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
  }),
);
