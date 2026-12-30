import { addTurn, inside, placed, seen, type Item, type Mark, type Rect } from "../../lib/pdf/plan";
import { drawPage, pageSize, type Viewable } from "../../lib/pdf/view";
import { t } from "../../lib/i18n";
import { $, el } from "../ui";
import { arts, type Drawn } from "./arts";
import { app, changed, docs, editItems, itemOf, setMarks, viewOf } from "./state";

/** One page filling the stage, with what is placed on it. */
const view = $("#view");
const sheet = $("#sheet");
const paper = $("#leaf");
const layer = $("#marks");

export let chosen = "";
export function chooseMark(id: string): void {
  if (chosen === id) return;
  chosen = id;
  changed();
}
export const markOf = (id: string): Mark | undefined => itemOf(app.at)?.marks.find((mark) => mark.id === id);

/** Shows another file's page in place of the original, to judge the result. */
let instead: (() => { file: Viewable; page: number } | null) | null = null;
export function showInstead(find: typeof instead): void {
  instead = find;
}
export let zoom = "fit";
export function setZoom(value: string): void {
  zoom = value;
  changed();
}

let shown = "";
let ratio = 0;
export function drawSheet(): void {
  const item = itemOf(app.at);
  const doc = item && docs.get(item.source);
  if (!item || !doc) return;
  if (chosen && !item.marks.some((mark) => mark.id === chosen)) chosen = "";
  const other = instead?.();
  const file = other?.file ?? viewOf(doc);
  const page = other?.page ?? item.page;
  // The result already carries the turn and the marks.
  const turn = other ? 0 : item.turn;
  const { clientWidth: wide, clientHeight: tall } = view;
  const key = [file.id, page, turn, zoom, wide, tall].join(" ");
  if (key !== shown) {
    shown = key;
    void paint(file, page, turn, key, wide, tall);
  }
  layer.hidden = !!other;
  drawMarks(item);
}
async function paint(file: Viewable, page: number, turn: number, key: string, wide: number, tall: number) {
  const stale = () => shown !== key;
  sheet.classList.add("busy");
  try {
    const size = await pageSize(file, page, turn);
    if (stale()) return;
    ratio = size.width / size.height;
    const width = zoom === "wide" ? Math.min(wide - 32, 1100) : Math.min(wide, tall * ratio);
    paper.style.width = `${width}px`;
    paper.style.aspectRatio = String(ratio);
    const item = itemOf(app.at);
    if (item) drawMarks(item);
    const dots = Math.min(3, devicePixelRatio || 1);
    const canvas = await drawPage(file, page, turn, { width: width * dots, height: (width / ratio) * dots }, stale);
    if (!canvas || stale()) return;
    paper.querySelector(":scope > canvas, :scope > p")?.remove();
    paper.prepend(canvas);
  } catch (error) {
    console.warn(error);
    if (stale()) return;
    paper.querySelector(":scope > canvas, :scope > p")?.remove();
    paper.prepend(el("p", { class: "note" }, t("No pudimos mostrar esta página, pero sigue en tu documento.")));
  } finally {
    if (!stale()) sheet.classList.remove("busy");
  }
}
new ResizeObserver(() => changed()).observe(view);

/* ---------- what is placed on the page ---------- */
const nodes = new Map<string, HTMLElement>();
let live: { id: string; rect: Rect } | null = null;

function drawMarks(item: Item) {
  const wanted = item.marks.flatMap((mark) => {
    const art = arts.get(mark.art);
    if (!art) return [];
    let node = nodes.get(mark.id);
    if (!node) {
      node = el("div", { class: "mark", tabIndex: 0, role: "group", "data-id": mark.id }, el("img", { alt: "", draggable: false }), el("i", { "data-grip": "" }));
      nodes.set(mark.id, node);
    }
    const image = $<HTMLImageElement>("img", node);
    if (image.src !== art.url) image.src = art.url;
    node.setAttribute("aria-label", art.kind === "sign" ? t("Firma: flechas para moverla, Mayús y flechas para cambiar su tamaño, Supr para quitarla") : t("Texto: flechas para moverlo, Mayús y flechas para cambiar su tamaño, Supr para quitarlo"));
    node.classList.toggle("on", mark.id === chosen);
    const rect = live?.id === mark.id ? live.rect : seen(mark, item);
    const { style } = node;
    style.left = `${rect.x * 100}%`;
    style.top = `${rect.y * 100}%`;
    style.width = `${rect.width * 100}%`;
    style.height = `${rect.height * 100}%`;
    const turn = addTurn(item.turn, -mark.turn);
    // Lying on its side, the picture swaps width and height inside its frame.
    const flat = turn % 180 !== 0;
    const across = (rect.width / rect.height) * ratio;
    image.style.width = flat ? `${100 / across}%` : "100%";
    image.style.height = flat ? `${100 * across}%` : "100%";
    image.style.transform = `translate(-50%, -50%) rotate(${turn}deg)`;
    return [node];
  });
  if (wanted.length !== layer.children.length || wanted.some((node, at) => layer.children[at] !== node)) {
    const active = document.activeElement;
    layer.replaceChildren(...wanted);
    if (active instanceof HTMLElement && layer.contains(active)) active.focus({ preventScroll: true });
  }
}

const POINT = { sign: 150, text: 0, tick: 16 };
/** Size of a picture on a page, as fractions of it. */
function sizeOn(art: Drawn, page: { width: number; height: number }): { width: number; height: number } {
  const { width: wide, height: tall } = art.canvas;
  let width = art.kind === "text" ? (wide / tall) * art.lines * 17 : POINT[art.kind];
  width = Math.min(width, page.width * 0.9, page.height * 0.5 * (wide / tall));
  return { width: width / page.width, height: (width * tall) / wide / page.height };
}
/** Put a picture on the page being looked at and leave it chosen. */
export async function place(art: Drawn): Promise<void> {
  const item = itemOf(app.at);
  const doc = item && docs.get(item.source);
  if (!item || !doc) return;
  const size = sizeOn(art, await pageSize(viewOf(doc), item.page, item.turn));
  const spot = { x: 0.5 - size.width / 2, y: (art.kind === "sign" ? 0.76 : 0.4) - size.height / 2 };
  // Not exactly on top of another one.
  while (item.marks.some((mark) => { const rect = seen(mark, item); return Math.abs(rect.x - spot.x) < 0.01 && Math.abs(rect.y - spot.y) < 0.01; })) {
    spot.x += 0.03;
    spot.y += 0.03;
  }
  const mark: Mark = { id: crypto.randomUUID(), art: art.id, turn: item.turn, ...inside({ ...size, ...spot }) };
  chosen = mark.id;
  setMarks(item.id, [...item.marks, mark]);
  // On a phone the panel is below the page: go back up to see what was placed.
  if (view.getBoundingClientRect().top < 0) $(".app").scrollIntoView({ behavior: "smooth" });
  requestAnimationFrame(() => requestAnimationFrame(() => nodes.get(mark.id)?.focus({ preventScroll: true })));
}
/** The same picture in the same place of every page. */
export async function placeEverywhere(id: string): Promise<number> {
  const from = itemOf(app.at);
  const mark = markOf(id);
  const doc = from && docs.get(from.source);
  if (!from || !mark || !doc) return 0;
  const rect = seen(mark, from);
  const home = await pageSize(viewOf(doc), from.page, from.turn);
  const spots = new Map<string, Mark>();
  for (const item of app.state.items) {
    const own = docs.get(item.source);
    if (item.id === from.id || !own || item.marks.some((other) => other.art === mark.art)) continue;
    const page = await pageSize(viewOf(own), item.page, item.turn);
    const size = { width: (rect.width * home.width) / page.width, height: (rect.height * home.height) / page.height };
    const turned = addTurn(mark.turn, item.turn - from.turn);
    spots.set(item.id, placed({ ...mark, id: crypto.randomUUID(), turn: turned }, inside({ ...size, x: rect.x, y: rect.y }), item));
  }
  editItems(spots.keys(), (item) => ({ ...item, marks: [...item.marks, spots.get(item.id)!] }));
  return spots.size;
}
export function removeMark(id: string): void {
  const item = itemOf(app.at);
  if (item) setMarks(item.id, item.marks.filter((mark) => mark.id !== id));
}
/** Another picture in the same spot, for a text that is being written. */
export function swapArt(id: string, art: Drawn): void {
  const item = itemOf(app.at);
  const mark = markOf(id);
  const old = mark && arts.get(mark.art);
  if (!item || !mark || !old) return;
  // Marks lie as they were placed, so their own width and height are the ones to change.
  const sideways = addTurn(item.turn, -mark.turn) % 180 !== 0;
  const shape = sideways ? 1 / ratio : ratio;
  const height = (mark.height / old.lines) * art.lines;
  const width = (height * (art.canvas.width / art.canvas.height)) / shape;
  setMarks(item.id, item.marks.map((one) => (one.id === id ? { ...one, art: art.id, width, height } : one)), `text ${id}`);
}
function settle(id: string, rect: Rect, key = "") {
  const item = itemOf(app.at);
  if (item) setMarks(item.id, item.marks.map((mark) => (mark.id === id ? placed(mark, rect, item) : mark)), key);
}
const scaled = (rect: Rect, by: number): Rect => {
  const most = Math.min((1 - rect.x) / rect.width, (1 - rect.y) / rect.height);
  const scale = Math.max(0.012 / Math.min(rect.width, rect.height), Math.min(by, most));
  return { ...rect, width: rect.width * scale, height: rect.height * scale };
};

layer.addEventListener("pointerdown", (event) => {
  const node = (event.target as Element).closest<HTMLElement>(".mark");
  const item = itemOf(app.at);
  if (!node || !item || app.mode !== "sign") return chooseMark("");
  const id = node.dataset.id!;
  const mark = markOf(id);
  if (!mark) return;
  chooseMark(id);
  const start = seen(mark, item);
  const box = layer.getBoundingClientRect();
  const grip = "grip" in (event.target as HTMLElement).dataset;
  node.setPointerCapture(event.pointerId);
  const move = (at: PointerEvent) => {
    const [dx, dy] = [(at.clientX - event.clientX) / box.width, (at.clientY - event.clientY) / box.height];
    live = { id, rect: grip ? scaled(start, 1 + Math.max(dx / start.width, dy / start.height)) : inside({ ...start, x: start.x + dx, y: start.y + dy }) };
    drawMarks(itemOf(app.at)!);
  };
  const end = () => {
    node.removeEventListener("pointermove", move);
    node.removeEventListener("pointerup", end);
    node.removeEventListener("pointercancel", end);
    const rect = live?.rect;
    live = null;
    if (rect) settle(id, rect);
  };
  node.addEventListener("pointermove", move);
  node.addEventListener("pointerup", end);
  node.addEventListener("pointercancel", end);
});
layer.addEventListener("focusin", (event) => {
  const node = (event.target as Element).closest<HTMLElement>(".mark");
  if (node) chooseMark(node.dataset.id!);
});
layer.addEventListener("keydown", (event) => {
  const item = itemOf(app.at);
  const mark = markOf(chosen);
  if (!item || !mark) return;
  if (event.key === "Delete" || event.key === "Backspace") {
    event.preventDefault();
    return removeMark(chosen);
  }
  if (event.key === "Escape") return chooseMark("");
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!way) return;
  event.preventDefault();
  event.stopPropagation();
  const rect = seen(mark, item);
  settle(chosen, event.shiftKey ? scaled(rect, 1 + (way[0] - way[1]) * 0.04) : inside({ ...rect, x: rect.x + way[0] * 0.004, y: rect.y + way[1] * 0.004 }), "nudge");
});

export function step(by: number): void {
  const { items } = app.state;
  const at = items.findIndex((item) => item.id === app.at);
  const next = items[Math.max(0, Math.min(items.length - 1, at + by))];
  if (!next || next.id === app.at) return;
  app.at = next.id;
  chosen = "";
  view.scrollTop = 0;
  changed();
}
