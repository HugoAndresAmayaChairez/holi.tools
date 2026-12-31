import { t, type Text } from "../../lib/i18n";
import { el, line } from "../ui";

/** Every change passes here: `key` joins the letters of one field into a single step of Undo. */
export type Changed = (key: string) => void;

interface FieldOptions {
  type?: string;
  hint?: Text;
  lines?: number;
  /** Which piece of the page leads here. */
  at?: string;
  mode?: string;
  complete?: string;
  wide?: boolean;
  list?: string;
}
/** A labeled input tied to one property. */
export function field<K extends string>(name: Text, of: Record<K, string>, key: K, changed: Changed, options: FieldOptions = {}): HTMLElement {
  const props = {
    value: of[key],
    placeholder: options.hint ? t(options.hint) : "",
    oninput: (event: Event) => {
      of[key] = (event.target as HTMLInputElement).value;
      if (options.lines) grow(event.target as HTMLTextAreaElement);
      changed(`${options.at ?? ""}-${key}`);
    },
    "data-at": options.at,
    inputmode: undefined as string | undefined,
  };
  const input = options.lines
    ? el("textarea", { ...props, rows: options.lines })
    : el("input", { ...props, type: options.type ?? "text", autocomplete: options.complete ?? "off" });
  if (options.mode) input.setAttribute("inputmode", options.mode);
  if (options.list) input.setAttribute("list", options.list);
  if (options.lines) requestAnimationFrame(() => grow(input as HTMLTextAreaElement));
  return el("label", { class: `field${options.wide ? " wide" : ""}` }, t(name), input);
}
/** Long texts show whole instead of scrolling inside a small box. */
function grow(area: HTMLTextAreaElement): void {
  if (CSS.supports("field-sizing", "content") || !area.scrollHeight) return;
  area.style.height = "auto";
  area.style.height = `${area.scrollHeight + 2}px`;
}
export const select = (name: string, value: string, options: [string, string][], pick: (value: string) => void, at?: string): HTMLSelectElement => {
  const made = el("select", { "aria-label": name, "data-at": at, onchange: () => pick(made.value) }, ...options.map(([id, text]) => el("option", { value: id }, text)));
  made.value = value;
  return made;
};
export const icon = (name: string, d: string, run: (event: Event) => void, extra: Record<string, unknown> = {}): HTMLButtonElement =>
  el("button", { type: "button", class: "tiny", "aria-label": name, title: name, onclick: run, ...extra }, line(d, 18));
export const ICONS = {
  trash: "M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7",
  plus: "M12 5.500v13M5.500 12h13",
  turn: "M7 10l5 5 5-5",
  copy: "M9 9h10v10H9zM5 15V5h10",
};

/** The grip that moves something in a list: drag it, or use the arrow keys. */
export function grip(name: string, item: HTMLElement, move: (from: number, to: number) => void): HTMLButtonElement {
  const siblings = () => [...item.parentElement!.children].filter((one) => one instanceof HTMLElement && one.dataset.move !== undefined) as HTMLElement[];
  const handle = icon(name, "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01", () => {}, { class: "tiny grip" });
  item.dataset.move = "";
  handle.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    const at = siblings().indexOf(item);
    if (at + step >= 0 && at + step < siblings().length) move(at, at + step);
  });
  handle.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    event.preventDefault();
    handle.focus();
    const all = siblings();
    const from = all.indexOf(item);
    const boxes = all.map((one) => one.getBoundingClientRect());
    const scroller = item.closest<HTMLElement>(".panel")!;
    const start = event.clientY + scroller.scrollTop;
    let to = from;
    let y = event.clientY;
    const shift = boxes[from].height + 8;
    const place = () => {
      const by = y + scroller.scrollTop - start;
      const middle = boxes[from].top + boxes[from].height / 2 + by;
      to = from;
      boxes.forEach((box, at) => {
        const half = box.top + box.height / 2;
        if (at < from && middle < half) to = Math.min(to, at);
        if (at > from && middle > half) to = Math.max(to, at);
      });
      item.style.transform = `translateY(${by}px)`;
      all.forEach((one, at) => {
        if (one !== item) one.style.transform = at > from && at <= to ? `translateY(${-shift}px)` : at < from && at >= to ? `translateY(${shift}px)` : "";
      });
    };
    // Near an edge the list moves on its own.
    const roll = setInterval(() => {
      const box = scroller.getBoundingClientRect();
      const speed = y < box.top + 60 ? -10 : y > box.bottom - 60 ? 10 : 0;
      if (speed) {
        scroller.scrollTop += speed;
        place();
      }
    }, 16);
    const drag = (next: PointerEvent) => {
      y = next.clientY;
      place();
    };
    const end = (last: PointerEvent) => {
      clearInterval(roll);
      handle.removeEventListener("pointermove", drag);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      item.classList.remove("lifted");
      all.forEach((one) => (one.style.transform = ""));
      if (last.type === "pointerup" && to !== from) move(from, to);
    };
    item.classList.add("lifted");
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener("pointermove", drag);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  });
  return handle;
}
export function moveIn<T>(list: T[], from: number, to: number): void {
  list.splice(to, 0, ...list.splice(from, 1));
}
