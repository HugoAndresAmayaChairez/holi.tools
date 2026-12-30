import { addTurn, groupsOf, moveItems, parsePages, type Item } from "../../lib/pdf/plan";
import { thumbOf } from "../../lib/pdf/view";
import { count, t } from "../../lib/i18n";
import { $, el, line } from "../ui";
import { app, changed, docs, editItems, itemOf, picked, put, viewOf } from "./state";

/** The table of pages: choose, move, turn and cut them. */
const view = $("#view");
const grid = $("#grid");
const cards = new Map<string, HTMLElement>();
let anchor = "";
let focus = "";

const SCISSORS = "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4 8.100 15.900M14.500 14.500 20 20M8.100 8.100 12 12";

function cardOf(item: Item): HTMLElement {
  const known = cards.get(item.id);
  if (known) return known;
  const card = el(
    "div",
    { class: "pg", role: "option", tabIndex: -1, "data-id": item.id },
    el("span", { class: "sheet" }, el("i", { class: "blank" })),
    el("span", { class: "num" }, el("i", {}), el("b", {})),
    el("button", { type: "button", class: "snip", tabIndex: -1, onclick: (event: Event) => { event.stopPropagation(); editItems([item.id], (one) => ({ ...one, cut: !one.cut })); } }, line(SCISSORS, 18)),
  );
  cards.set(item.id, card);
  near.observe(card);
  return card;
}

/** Pictures are drawn only for pages close to the screen. */
const near = new IntersectionObserver(
  (entries) => entries.forEach(({ target, isIntersecting }) => {
    (target as HTMLElement).dataset.near = String(isIntersecting);
    if (isIntersecting) void picture(target as HTMLElement);
  }),
  { root: view, rootMargin: "400px" },
);
async function picture(card: HTMLElement): Promise<void> {
  const item = itemOf(card.dataset.id!);
  const doc = item && docs.get(item.source);
  if (!item || !doc) return;
  const key = `${viewOf(doc).id} ${item.page}`;
  if (card.dataset.shown === key) return;
  card.dataset.shown = key;
  try {
    const src = await thumbOf(viewOf(doc), item.page);
    if (card.dataset.shown !== key) return;
    const image = el("img", { src, alt: "", draggable: false });
    await image.decode();
    $(".sheet", card).replaceChildren(image);
    turnPicture(card, itemOf(item.id)?.turn ?? 0);
  } catch (error) {
    console.warn(error);
    $(".sheet", card).replaceChildren(el("i", { class: "blank" }, t("Sin vista previa")));
  }
}
function turnPicture(card: HTMLElement, turn: number) {
  const image = card.querySelector("img");
  if (!image) return;
  const { naturalWidth: wide, naturalHeight: tall } = image;
  const flat = turn % 180 !== 0;
  image.style.setProperty("--wide", String(wide));
  image.style.setProperty("--tall", String(tall));
  // The frame is 3 by 4; the page grows until it touches one side, lying or standing.
  const fit = flat ? Math.min(3 / tall, 4 / wide) : Math.min(3 / wide, 4 / tall);
  image.style.width = `${((wide * fit) / 3) * 100}%`;
  // Shortest way round, so four turns do not spin back.
  const before = Number(image.dataset.angle ?? turn);
  const angle = before + (((turn - before) % 360) + 540) % 360 - 180;
  image.dataset.angle = String(angle);
  image.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
}

export function drawGrid(): void {
  const { items, settings } = app.state;
  const wanted = items.map(cardOf);
  if (wanted.length !== grid.children.length || wanted.some((card, at) => grid.children[at] !== card)) {
    const active = document.activeElement;
    grid.replaceChildren(...wanted);
    if (active instanceof HTMLElement && grid.contains(active)) active.focus({ preventScroll: true });
  }
  for (const [id, card] of cards) {
    if (card.isConnected || itemOf(id)) continue;
    near.unobserve(card);
    cards.delete(id);
  }
  const splitting = app.mode === "split" && settings.split !== "one";
  const starts = new Map(splitting ? groupsOf(items, settings).map((group, at) => [group[0].id, at]) : []);
  grid.classList.toggle("cutting", app.mode === "split" && settings.split === "cuts");
  grid.classList.toggle("parted", splitting);
  if (!items.some((item) => item.id === focus)) focus = items[0]?.id ?? "";
  let part = 0;
  items.forEach((item, at) => {
    const card = cards.get(item.id)!;
    const doc = docs.get(item.source);
    const on = picked.has(item.id);
    card.classList.toggle("on", on);
    card.setAttribute("aria-selected", String(on));
    card.tabIndex = item.id === focus ? 0 : -1;
    card.setAttribute("aria-label", t("Página {0}, de {1}", at + 1, doc?.name ?? ""));
    $(".num b", card).textContent = String(at + 1);
    $(".num i", card).style.background = doc?.color ?? "";
    const start = starts.get(item.id);
    if (start !== undefined) part = start;
    card.classList.toggle("odd", splitting && part % 2 === 1);
    card.dataset.start = start === undefined ? "" : t("Archivo {0}", start + 1);
    const snip = $<HTMLButtonElement>(".snip", card);
    snip.setAttribute("aria-pressed", String(!!item.cut));
    snip.setAttribute("aria-label", item.cut ? t("Quitar el corte antes de la página {0}", at + 1) : t("Cortar antes de la página {0}", at + 1));
    card.classList.toggle("marked", item.marks.length > 0);
    turnPicture(card, item.turn);
    if (card.dataset.near === "true") void picture(card);
  });
}

/* ---------- choosing ---------- */
function choose(id: string, event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; pointerType?: string }) {
  const { items } = app.state;
  const many = event.ctrlKey || event.metaKey || (event as PointerEvent).pointerType === "touch";
  if (event.shiftKey && anchor) {
    const [from, to] = [items.findIndex((item) => item.id === anchor), items.findIndex((item) => item.id === id)].sort((a, b) => a - b);
    if (!many) picked.clear();
    items.slice(Math.max(0, from), to + 1).forEach((item) => picked.add(item.id));
  } else if (many) {
    if (!picked.delete(id)) picked.add(id);
    anchor = id;
  } else {
    const only = picked.size === 1 && picked.has(id);
    picked.clear();
    if (!only) picked.add(id);
    anchor = id;
  }
  focus = id;
  changed();
}
export function chooseAll(): void {
  app.state.items.forEach((item) => picked.add(item.id));
  changed();
}
export function chooseNone(): void {
  picked.clear();
  changed();
}
export function chooseDoc(source: number): void {
  picked.clear();
  const mine = app.state.items.filter((item) => item.source === source);
  mine.forEach((item) => picked.add(item.id));
  if (mine[0]) cards.get(mine[0].id)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  changed();
}
/** Pages written as "1-3, 8"; false when the text makes no sense. */
export function chooseText(text: string): boolean {
  const pages = parsePages(text, app.state.items.length);
  if (!pages) return false;
  picked.clear();
  pages.forEach((page) => picked.add(app.state.items[page].id));
  changed();
  return true;
}

/* ---------- acting on what is chosen ---------- */
export function turnPicked(by: number): void {
  if (picked.size) editItems(picked, (item) => ({ ...item, turn: addTurn(item.turn, by) }));
}
export function removePicked(): void {
  if (!picked.size) return;
  const { items } = app.state;
  const at = items.findIndex((item) => picked.has(item.id));
  const kept = items.filter((item) => !picked.has(item.id));
  focus = (kept[at] ?? kept[at - 1])?.id ?? "";
  put({ items: kept });
  if (grid.contains(document.activeElement) || document.activeElement === document.body) requestAnimationFrame(() => cards.get(focus)?.focus({ preventScroll: true }));
}
export function doublePicked(): void {
  if (!picked.size) return;
  const { items } = app.state;
  const copies = items.filter((item) => picked.has(item.id)).map((item) => ({ ...item, id: crypto.randomUUID(), cut: false }));
  const last = Math.max(...items.map((item, at) => (picked.has(item.id) ? at : -1)));
  picked.clear();
  copies.forEach((item) => picked.add(item.id));
  put({ items: [...items.slice(0, last + 1), ...copies, ...items.slice(last + 1)] });
}
export function reverse(): void {
  const { items } = app.state;
  if (picked.size < 2) return put({ items: [...items].reverse() });
  const chosen = items.filter((item) => picked.has(item.id)).reverse();
  put({ items: items.map((item) => (picked.has(item.id) ? chosen.shift()! : item)) });
}
/** Two scans of a stack, fronts and then backs, become pages in reading order. */
export function weave(): void {
  const { items } = app.state;
  const half = Math.ceil(items.length / 2);
  put({ items: items.slice(0, half).flatMap((item, at) => (items[half + at] ? [item, items[half + at]] : [item])) });
}

/* ---------- moving with the pointer ---------- */
const HOLD = 280;
let drag: { id: string; x: number; y: number; on: boolean; to: number; timer: number; ghost?: HTMLElement; pointer: number; touch: boolean } | null = null;
const place = $("#place");

function lift(x: number, y: number) {
  if (!drag || drag.on) return;
  drag.on = true;
  if (!picked.has(drag.id)) {
    picked.clear();
    picked.add(drag.id);
    changed();
  }
  const card = cards.get(drag.id)!;
  const ghost = $(".sheet", card).cloneNode(true) as HTMLElement;
  ghost.classList.add("ghost");
  ghost.style.width = `${Math.min(130, card.offsetWidth)}px`;
  if (picked.size > 1) ghost.append(el("b", {}, String(picked.size)));
  document.body.append(ghost);
  drag.ghost = ghost;
  grid.classList.add("moving");
  if (drag.touch) navigator.vibrate?.(12);
  aim(x, y);
}
/** Find the gap between pages that is closest to the pointer. */
function aim(x: number, y: number) {
  if (!drag?.ghost) return;
  drag.ghost.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(3deg)`;
  let best = Infinity;
  let box: DOMRect | null = null;
  let after = false;
  const list = [...grid.children];
  for (const [at, card] of list.entries()) {
    const rect = card.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) continue;
    const far = Math.hypot(x - (rect.left + rect.width / 2), (y - (rect.top + rect.height / 2)) * 1.6);
    if (far < best) {
      best = far;
      box = rect;
      after = x > rect.left + rect.width / 2;
      drag.to = at + (after ? 1 : 0);
    }
  }
  if (!box) return;
  const frame = grid.getBoundingClientRect();
  place.hidden = false;
  place.style.height = `${box.height}px`;
  place.style.transform = `translate(${(after ? box.right + 7 : box.left - 7) - frame.left - 2}px, ${box.top - frame.top}px)`;
}
let pointer = { x: 0, y: 0 };
/** Letting go of a page also counts as a click on the table, which must not undo the choice. */
let dropped = -1e4;
function glide() {
  if (!drag?.on) return;
  const { top, bottom } = view.getBoundingClientRect();
  const edge = 70;
  const pull = pointer.y < top + edge ? pointer.y - top - edge : pointer.y > bottom - edge ? pointer.y - bottom + edge : 0;
  if (pull) {
    view.scrollTop += pull / 5;
    aim(pointer.x, pointer.y);
  }
  requestAnimationFrame(glide);
}
function stop(done: boolean) {
  if (!drag) return;
  clearTimeout(drag.timer);
  const { on, to, ghost } = drag;
  drag = null;
  ghost?.remove();
  place.hidden = true;
  grid.classList.remove("moving");
  if (!on || !done) return;
  const { items } = app.state;
  const moved = moveItems(items, picked, to);
  if (moved.some((item, at) => item !== items[at])) put({ items: moved });
}
grid.addEventListener("pointerdown", (event) => {
  const card = (event.target as Element).closest<HTMLElement>(".pg");
  if (!card || event.button !== 0 || (event.target as Element).closest(".snip")) return;
  const touch = event.pointerType === "touch";
  const { clientX: x, clientY: y } = event;
  stop(false);
  drag = { id: card.dataset.id!, x, y, on: false, to: 0, pointer: event.pointerId, touch, timer: 0 };
  pointer = { x, y };
  // On a phone a quick slide scrolls; holding a page lifts it.
  if (touch) drag.timer = window.setTimeout(() => { lift(x, y); glide(); }, HOLD);
});
addEventListener("pointermove", (event) => {
  if (!drag || event.pointerId !== drag.pointer) return;
  pointer = { x: event.clientX, y: event.clientY };
  const far = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
  if (!drag.on) {
    if (drag.touch) return far > 10 ? stop(false) : undefined;
    if (far < 6) return;
    lift(event.clientX, event.clientY);
    glide();
  }
  aim(event.clientX, event.clientY);
});
addEventListener("pointerup", (event) => {
  if (!drag || event.pointerId !== drag.pointer) return;
  const { id, on } = drag;
  if (on) dropped = event.timeStamp;
  stop(true);
  if (!on) choose(id, event);
});
addEventListener("pointercancel", () => stop(false));
grid.addEventListener("touchmove", (event) => drag?.on && event.preventDefault(), { passive: false });
// The browser's own picture dragging would cancel ours.
grid.addEventListener("dragstart", (event) => event.preventDefault());
grid.addEventListener("contextmenu", (event) => drag?.touch && event.preventDefault());

export function openAlone(id: string): void {
  app.at = id;
  app.alone = true;
  changed();
}
grid.addEventListener("dblclick", (event) => {
  const card = (event.target as Element).closest<HTMLElement>(".pg");
  if (card && !(event.target as Element).closest(".snip")) openAlone(card.dataset.id!);
});

/* ---------- moving with the keyboard ---------- */
grid.addEventListener("focusin", (event) => (focus = (event.target as Element).closest<HTMLElement>(".pg")?.dataset.id ?? focus));
grid.addEventListener("keydown", (event) => {
  const { items } = app.state;
  const at = items.findIndex((item) => item.id === focus);
  if (at < 0 || (event.target as Element).closest(".snip")) return;
  const row = () => {
    const tops = [...grid.children].map((card) => (card as HTMLElement).offsetTop);
    return Math.max(1, tops.filter((top) => top === tops[0]).length);
  };
  const steps: Record<string, () => number> = { ArrowLeft: () => -1, ArrowRight: () => 1, ArrowUp: () => -row(), ArrowDown: () => row(), Home: () => -at, End: () => items.length - 1 - at };
  const step = steps[event.key]?.();
  if (step !== undefined) {
    event.preventDefault();
    if (event.altKey) {
      if (!picked.has(focus)) {
        picked.clear();
        picked.add(focus);
      }
      const places = items.flatMap((item, index) => (picked.has(item.id) ? [index] : []));
      const to = step < 0 ? Math.max(0, places[0] + step) : Math.min(items.length, places[places.length - 1] + 1 + step);
      return put({ items: moveItems(items, picked, to) });
    }
    const next = items[Math.max(0, Math.min(items.length - 1, at + step))];
    if (event.shiftKey) return choose(next.id, event), void requestAnimationFrame(() => cards.get(next.id)?.focus());
    focus = next.id;
    changed();
    requestAnimationFrame(() => cards.get(next.id)?.focus());
  } else if (event.key === " ") {
    event.preventDefault();
    choose(focus, { shiftKey: event.shiftKey, ctrlKey: true, metaKey: false });
  } else if (event.key === "Enter") openAlone(focus);
  else if (event.key === "Delete" || event.key === "Backspace") {
    if (!picked.size) picked.add(focus);
    removePicked();
  }
});
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && drag) return stop(false);
  const typing = (event.target as Element).closest?.("input, textarea, select");
  if (typing || app.alone || app.mode === "sign" || app.mode === "bank" || !app.state.items.length) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
    event.preventDefault();
    chooseAll();
  } else if (event.key === "Escape" && picked.size) chooseNone();
  else if ((event.key === "Delete" || event.key === "Backspace") && !grid.contains(event.target as Node)) removePicked();
});
view.addEventListener("click", (event) => {
  if ((event.target === grid || event.target === view) && event.timeStamp - dropped > 300) chooseNone();
});
export const pickedText = (): string => (picked.size ? count(picked.size, "{0} elegida", "{0} elegidas") : "");
