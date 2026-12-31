import { count, LOCALE, t, type Text } from "../../lib/i18n";
import type { Doubt } from "../../lib/lists/fix";
import type { Answers, Line, Shown, View } from "../../lib/lists/lists.worker";
import { $, el, line as icon, typing } from "../ui";
import { ask } from "./worker";

/** A table that only draws what is on screen, so a hundred thousand rows feel like ten. */
const TALL = 38;
const PAGE = 80;
const table = $("#table");
const heads = $("#heads");
const body = $("#body");
const note = $("#note");
const back = $<HTMLButtonElement>("#undo-cell");
const number = new Intl.NumberFormat(LOCALE);

const WHY: Record<Doubt, Text> = {
  phone: "No tiene los dígitos de un teléfono de ese país.",
  phones: "Aquí hay más de un teléfono.",
  email: "No parece un correo completo.",
  date: "Esa fecha no existe o no la entendimos.",
  number: "No es una cantidad.",
  code: "No pasa la revisión de una CURP o un RFC.",
  zip: "Un código postal tiene 5 dígitos.",
  digits: "Excel recortó este número antes de guardarlo. Búscalo en la lista original.",
};
const ICONS: Record<Shown["kind"], string> = {
  text: "M5 7h14M5 12h14M5 17h8",
  name: "M12 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM5 19.500c.8-3.500 3.500-5 7-5s6.200 1.500 7 5",
  phone: "M7 4h3l1.500 4-2 1.500a11 11 0 0 0 5 5l1.500-2 4 1.500v3a2 2 0 0 1-2 2A15 15 0 0 1 5 6a2 2 0 0 1 2-2z",
  email: "M4 6.500h16v11H4zM4 7.500l8 6 8-6",
  date: "M5 6h14v13H5zM5 10.500h14M9 4v3M15 4v3",
  number: "M9.500 4.500 7.500 19.500M16.500 4.500l-2 15M5 9.500h15M4 14.500h15",
  code: "M4 6h16v12H4zM7.500 10h4M7.500 14h9",
  zip: "M12 20s6-5.500 6-10a6 6 0 0 0-12 0c0 4.500 6 10 6 10zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
};
export const kindIcon = (kind: Shown["kind"], size = 18) => icon(ICONS[kind], size);

export interface Actions {
  edit(row: number, column: string, text: string): void;
  restore(row: number, column: string, text: string): void;
  remove(row: number): void;
  spare(row: number): void;
  menu(column: Shown, from: HTMLElement): void;
}
let actions: Actions;
let columns: Shown[] = [];
let view: View = "all";
let find = "";
let total = 0;
/** Changes whenever the rows do, so late answers are ignored. */
let version = 0;
let pages = new Map<number, Line[] | null>();
let drawn = new Map<number, HTMLElement>();
let active = { row: 0, column: 0 };
let editor: HTMLInputElement | null = null;
let sortBy: { by: string; down: boolean } | null = null;
let counted: (total: number) => void = () => undefined;

const lineAt = (row: number): Line | undefined => pages.get(Math.floor(row / PAGE))?.[row % PAGE];

async function load(page: number, mine = version): Promise<void> {
  if (pages.has(page)) return;
  pages.set(page, null);
  try {
    const found: Answers["rows"] = await ask({ kind: "rows", view, find, from: page * PAGE, to: (page + 1) * PAGE });
    if (mine !== version) return;
    pages.set(page, found.lines);
    if (found.total !== total) resize(found.total);
    for (const [row, made] of drawn) {
      if (Math.floor(row / PAGE) !== page) continue;
      made.remove();
      drawn.delete(row);
    }
    paint();
  } catch (error) {
    console.error(error);
    if (mine === version) pages.delete(page);
  }
}
function resize(next: number) {
  total = next;
  body.style.height = `${total * TALL}px`;
  table.setAttribute("aria-rowcount", String(total + 1));
  active.row = Math.max(0, Math.min(active.row, total - 1));
  counted(total);
}
function cellOf(line: Line, row: number, at: number): HTMLElement {
  const mark = line.marks[at];
  const text = line.cells[at];
  return el("div", { class: `cell${mark ? ` m${mark}` : ""}${columns[at].right ? " end" : ""}`, role: "gridcell", id: `c${row}-${at}`, "data-at": String(at), "aria-colindex": String(at + 2), title: text.length > 24 ? text : undefined }, text.replace(/\n/g, " ↵ "));
}
function draw(row: number): HTMLElement {
  const line = lineAt(row);
  const made = el("div", { class: `tr${line?.role ? ` ${line.role}` : ""}`, role: "row", "aria-rowindex": String(row + 2), "data-row": String(row) });
  made.style.transform = `translateY(${row * TALL}px)`;
  if (!line) return made;
  const spare = line.role === "out";
  const name = spare ? t("No es repetido, conservarlo") : t("Quitar este renglón");
  made.append(
    el("div", { class: "num", role: "rowheader" }, el("span", {}, spare ? "" : number.format(row + 1)), line.role !== "stays" && el("button", { type: "button", tabIndex: -1, title: name, "aria-label": name, onclick: () => (spare ? actions.spare(line.id) : actions.remove(line.id)) }, icon(spare ? "M5 12.500l4.500 4.500L19 7.500" : "M7 7l10 10M17 7 7 17", 16))),
    ...line.cells.map((_, at) => cellOf(line, row, at)),
  );
  return made;
}
function paint(): void {
  if (table.hidden) return;
  const top = Math.max(0, table.scrollTop - TALL);
  const from = Math.max(0, Math.floor(top / TALL) - 6);
  const to = Math.min(total, Math.ceil((top + table.clientHeight) / TALL) + 8);
  for (const [row, made] of drawn)
    if (row < from || row >= to) {
      made.remove();
      drawn.delete(row);
    }
  for (let row = from; row < to; row++) {
    if (drawn.has(row)) continue;
    const made = draw(row);
    drawn.set(row, made);
    body.append(made);
  }
  for (let page = Math.floor(from / PAGE); page <= Math.floor(Math.max(from, to - 1) / PAGE); page++) void load(page);
  point();
}
let waiting = 0;
table.addEventListener("scroll", () => {
  cancelAnimationFrame(waiting);
  waiting = requestAnimationFrame(paint);
});
new ResizeObserver(() => paint()).observe(table);

/* ---------- where the person is ---------- */
function point(): void {
  body.querySelector(".here")?.classList.remove("here");
  const cell = document.getElementById(`c${active.row}-${active.column}`);
  cell?.classList.add("here");
  if (cell) table.setAttribute("aria-activedescendant", cell.id);
  else table.removeAttribute("aria-activedescendant");
  const line = lineAt(active.row);
  const mark = line?.marks[active.column];
  back.hidden = !mark || line?.role === "out";
  if (!line || !columns[active.column]) {
    note.textContent = "";
    return;
  }
  const before = line.before[active.column];
  const doubt = line.doubts[active.column];
  const what = doubt ? t(WHY[doubt]) : mark === 4 ? t("Este dato viene de un renglón repetido.") : mark ? (before ? t("Antes decía: {0}", before) : t("Estaba vacío.")) : "";
  if (mark === 2 && before === line.cells[active.column]) back.hidden = true;
  note.replaceChildren(el("b", {}, t("{0}, renglón {1}", line.file, number.format(line.line))), what && el("span", { class: doubt ? "hot" : "" }, what) || "");
}
function show(row: number, column: number): void {
  active = { row: Math.max(0, Math.min(total - 1, row)), column: Math.max(0, Math.min(columns.length - 1, column)) };
  const top = active.row * TALL;
  const room = table.clientHeight - heads.offsetHeight;
  if (top < table.scrollTop) table.scrollTop = top;
  else if (top + TALL > table.scrollTop + room) table.scrollTop = top + TALL - room;
  paint();
  document.getElementById(`c${active.row}-${active.column}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function edit(first?: string): void {
  const line = lineAt(active.row);
  const cell = document.getElementById(`c${active.row}-${active.column}`);
  const column = columns[active.column];
  if (!line || !cell || !column || line.role === "out" || editor) return;
  const text = line.cells[active.column];
  const input = el("input", { type: "text", value: first ?? text, "aria-label": column.name });
  editor = input;
  let closed = false;
  const close = (save: boolean, step?: [number, number]) => {
    if (closed) return;
    closed = true;
    editor = null;
    const next = input.value;
    input.remove();
    cell.classList.remove("writing");
    if (step) {
      table.focus({ preventScroll: true });
      show(active.row + step[0], active.column + step[1]);
    }
    if (save && next !== text) actions.edit(line.id, column.id, next);
  };
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") close(true, [event.shiftKey ? -1 : 1, 0]);
    else if (event.key === "Tab") close(true, [0, event.shiftKey ? -1 : 1]);
    else if (event.key === "Escape") close(false, [0, 0]);
    else return;
    event.preventDefault();
  });
  input.addEventListener("blur", () => close(true));
  cell.classList.add("writing");
  cell.append(input);
  input.focus();
  if (first === undefined) input.select();
}
body.addEventListener("pointerdown", (event) => {
  const cell = (event.target as Element).closest<HTMLElement>(".cell");
  if (!cell || cell.contains(editor)) return;
  show(Number(cell.parentElement!.dataset.row), Number(cell.dataset.at));
});
body.addEventListener("dblclick", (event) => {
  if ((event.target as Element).closest(".cell")) edit();
});
table.addEventListener("keydown", (event) => {
  if (typing(event.target) || (event.target as Element).closest("button")) return;
  const { key } = event;
  const control = event.ctrlKey || event.metaKey;
  const page = Math.max(1, Math.floor(table.clientHeight / TALL) - 2);
  const moves: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1], PageDown: [page, 0], PageUp: [-page, 0] };
  if (moves[key]) show(active.row + moves[key][0] * (control ? total : 1), active.column + moves[key][1] * (control ? columns.length : 1));
  else if (key === "Home") show(control ? 0 : active.row, 0);
  else if (key === "End") show(control ? total - 1 : active.row, columns.length - 1);
  else if (key === "Enter" || key === "F2") edit();
  else if (key === "Delete" || key === "Backspace") {
    const line = lineAt(active.row);
    if (line && line.role !== "out" && line.cells[active.column]) actions.edit(line.id, columns[active.column].id, "");
  } else if (control && key.toLowerCase() === "c" && !getSelection()?.toString()) void navigator.clipboard?.writeText(lineAt(active.row)?.cells[active.column] ?? "");
  else if (!control && !event.altKey && key.length === 1 && key !== " ") edit(key);
  else return;
  event.preventDefault();
});
back.addEventListener("click", () => {
  const line = lineAt(active.row);
  if (line) actions.restore(line.id, columns[active.column].id, line.before[active.column] ?? "");
  table.focus({ preventScroll: true });
});

/* ---------- what comes from outside ---------- */
function drawHeads(): void {
  const widths = columns.map(({ name, wide }) => Math.round(Math.min(340, Math.max(96, name.length * 9 + 74, wide * 8.1 + 30))));
  table.style.setProperty("--columns", `64px ${widths.map((width) => `${width}px`).join(" ")}`);
  table.style.setProperty("--wide", `${64 + widths.reduce((sum, width) => sum + width, 0)}px`);
  table.setAttribute("aria-colcount", String(columns.length + 1));
  heads.replaceChildren(
    el("div", { class: "num", role: "columnheader" }, el("span", { class: "sr" }, t("Renglón"))),
    ...columns.map((column, at) => {
      const sorted = sortBy?.by === column.id;
      return el("div", { class: "head", role: "columnheader", "aria-colindex": String(at + 2), "aria-sort": sorted ? (sortBy!.down ? "descending" : "ascending") : undefined },
        el("button", { type: "button", "data-column": column.id, "aria-haspopup": "dialog", title: column.name, onclick: (event: MouseEvent) => actions.menu(column, event.currentTarget as HTMLElement) }, kindIcon(column.kind), el("b", {}, column.name), icon(sorted ? (sortBy!.down ? "M12 5v14M7 14l5 5 5-5" : "M12 19V5M7 10l5-5 5 5") : "M7 10l5 5 5-5", 16)));
    }),
  );
}
export const setup = (how: Actions, tell: (total: number) => void): void => {
  actions = how;
  counted = tell;
};
/** Show other rows. What is on screen stays until the new ones arrive, so nothing blinks. */
export async function refresh(next: { columns: Shown[]; view: View; find: string; sort: typeof sortBy; top?: boolean }): Promise<void> {
  const mine = ++version;
  const start = next.top ? 0 : table.scrollTop;
  const first = Math.floor(Math.max(0, start / TALL - 6) / PAGE);
  const last = Math.floor((start + (table.clientHeight || 900)) / TALL / PAGE) + 1;
  const found = await ask({ kind: "rows", view: next.view, find: next.find, from: first * PAGE, to: (last + 1) * PAGE });
  if (mine !== version) return;
  ({ columns, view, find } = next);
  sortBy = next.sort;
  pages = new Map();
  for (let page = first; page <= last; page++) pages.set(page, found.lines.slice((page - first) * PAGE, (page - first + 1) * PAGE));
  editor = null;
  drawHeads();
  for (const made of drawn.values()) made.remove();
  drawn = new Map();
  resize(found.total);
  if (next.top) table.scrollTop = 0;
  active.column = Math.min(active.column, Math.max(0, columns.length - 1));
  paint();
}
export const rowsText = (amount: number): string => (amount === 1 ? count(1, "{0} renglón", "{0} renglones") : t("{0} renglones", number.format(amount)));
