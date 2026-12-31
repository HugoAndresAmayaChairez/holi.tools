/** Move and resize the parts of a label over its drawing. It knows places in millimetres, not what each part says. */
import type { Item } from "../../lib/labels/design";
import { $, el } from "../ui";

interface Watch {
  select(id: string | null): void;
  /** While it moves: only the drawing changes. */
  preview(item: Item): void;
  done(item: Item): void;
  remove(id: string): void;
  edit(): void;
}
type Box = Pick<Item, "x" | "y" | "w" | "h">;
/** Which sides a grip pulls, as [horizontal, vertical]. */
const GRIPS: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
const round = (value: number) => Math.round(value * 100) / 100;
/** Codes are square and photos keep the shape they were given. */
const locked = (item: Item) => item.kind === "qr";

export class Editor {
  private root = $("#items");
  private made = new Map<string, HTMLElement>();
  private size: [number, number] = [1, 1];
  private items: Item[] = [];
  private on: string | null = null;

  constructor(private watch: Watch) {
    // Touching outside the label leaves the part.
    $("#view").addEventListener("pointerdown", (event) => {
      if (!(event.target as Element).closest(".it, .dock")) watch.select(null);
    });
  }

  render(items: Item[], size: [number, number], on: string | null, name: (item: Item) => string, bad: Set<string>): void {
    this.items = items;
    this.size = size;
    this.on = on;
    const seen = new Set(items.map((item) => item.id));
    for (const [id, part] of this.made)
      if (!seen.has(id)) {
        part.remove();
        this.made.delete(id);
      }
    items.forEach((item, at) => {
      const part = this.made.get(item.id) ?? this.make(item.id);
      if (this.root.children[at] !== part) this.root.insertBefore(part, this.root.children[at] ?? null);
      part.classList.toggle("on", item.id === on);
      part.classList.toggle("bad", bad.has(item.id));
      part.setAttribute("aria-label", name(item));
      part.setAttribute("aria-pressed", String(item.id === on));
      this.place(part, item);
      const grips = part.querySelectorAll(".grip");
      if (item.id !== on) grips.forEach((grip) => grip.remove());
      else if (!grips.length)
        for (const [x, y] of GRIPS) {
          if (locked(item) && (!x || !y)) continue;
          const grip = el("span", { class: "grip" });
          grip.style.left = `${(x + 1) * 50}%`;
          grip.style.top = `${(y + 1) * 50}%`;
          grip.style.cursor = !x ? "ns-resize" : !y ? "ew-resize" : x === y ? "nwse-resize" : "nesw-resize";
          grip.addEventListener("pointerdown", (event) => this.drag(event, item.id, [x, y]));
          part.append(grip);
        }
    });
  }
  private place(part: HTMLElement, { x, y, w, h }: Box): void {
    const [wide, tall] = this.size;
    Object.assign(part.style, { left: `${(x / wide) * 100}%`, top: `${(y / tall) * 100}%`, width: `${(w / wide) * 100}%`, height: `${(h / tall) * 100}%` });
  }
  private make(id: string): HTMLElement {
    const part = el("div", { class: "it", role: "button", tabIndex: 0 });
    part.addEventListener("pointerdown", (event) => this.drag(event, id, null));
    part.addEventListener("dblclick", () => this.watch.edit());
    part.addEventListener("keydown", (event) => this.key(event, id));
    this.made.set(id, part);
    return part;
  }
  private item = (id: string) => this.items.find((item) => item.id === id)!;

  private key(event: KeyboardEvent, id: string): void {
    const item = this.item(id);
    const step = event.shiftKey ? 5 : 0.5;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (by) this.watch.done({ ...item, x: round(item.x + by[0]), y: round(item.y + by[1]) });
    else if (event.key === "Delete" || event.key === "Backspace") this.watch.remove(id);
    else if (event.key === "Escape") this.watch.select(null);
    else if (event.key === "Enter" || event.key === " ") {
      this.watch.select(id);
      if (event.key === "Enter") this.watch.edit();
    } else return;
    event.preventDefault();
  }

  private drag(event: PointerEvent, id: string, grip: [number, number] | null): void {
    if (event.button) return;
    event.stopPropagation();
    if (this.on !== id) this.watch.select(id);
    const part = this.made.get(id)!;
    part.focus({ preventScroll: true });
    event.preventDefault();
    const from = this.item(id);
    // Millimetres of one pixel, which changes with the size of the window.
    const unit = this.size[0] / this.root.getBoundingClientRect().width;
    const [startX, startY] = [event.clientX, event.clientY];
    let now: Item = from;
    let moved = false;
    const move = (to: PointerEvent) => {
      const [dx, dy] = [(to.clientX - startX) * unit, (to.clientY - startY) * unit];
      if (!moved && Math.hypot(dx, dy) < 3 * unit) return;
      moved = true;
      const box = grip ? this.pull(from, grip, dx, dy) : { x: from.x + dx, y: from.y + dy, w: from.w, h: from.h };
      now = { ...from, ...this.snap(id, box, grip, to.altKey ? 0 : 6 * unit, locked(from)) };
      this.place(part, now);
      this.watch.preview(now);
    };
    const end = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      this.guides([]);
      if (moved) this.watch.done(now);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  }
  private pull(from: Item, [sx, sy]: [number, number], dx: number, dy: number): Box {
    const least = 1;
    let w = sx ? Math.max(least, from.w + sx * dx) : from.w;
    let h = sy ? Math.max(from.kind === "box" ? 0.3 : least, from.h + sy * dy) : from.h;
    if (locked(from)) w = h = Math.max(least, Math.max(from.w + sx * dx, from.h + sy * dy));
    return { x: sx < 0 ? from.x + from.w - w : from.x, y: sy < 0 ? from.y + from.h - h : from.y, w, h };
  }
  /** Stick to the edges and centres of the label and of the other parts when it is close. */
  private snap(id: string, box: Box, grip: [number, number] | null, near: number, square: boolean): Box {
    const others = this.items.filter((item) => item.id !== id);
    const lines: ["v" | "h", number][] = [];
    const made = { ...box };
    const axis = (start: "x" | "y", long: "w" | "h", full: number, side: number | null, way: "v" | "h") => {
      const marks = [0, full / 2, full, ...others.flatMap((item) => [item[start], item[start] + item[long] / 2, item[start] + item[long]])];
      const edges = side === null ? [0, 0.5, 1] : side < 0 ? [0] : side > 0 ? [1] : [];
      let best: { off: number; mark: number; edge: number } | null = null;
      for (const edge of edges)
        for (const mark of marks) {
          const off = mark - (box[start] + box[long] * edge);
          if (Math.abs(off) <= near && (!best || Math.abs(off) < Math.abs(best.off))) best = { off, mark, edge };
        }
      if (!best) return;
      if (side === null) made[start] += best.off;
      else if (side < 0) {
        made[start] += best.off;
        made[long] = Math.max(0.3, made[long] - best.off);
      } else made[long] = Math.max(0.3, made[long] + best.off);
      lines.push([way, (best.mark / full) * 100]);
    };
    if (near && !(square && grip)) {
      axis("x", "w", this.size[0], grip && grip[0], "v");
      axis("y", "h", this.size[1], grip && grip[1], "h");
    }
    this.guides(lines);
    return { x: round(made.x), y: round(made.y), w: round(made.w), h: round(made.h) };
  }
  private guides(lines: ["v" | "h", number][]): void {
    const board = $("#board");
    board.querySelectorAll(".guide").forEach((line) => line.remove());
    for (const [way, at] of lines) {
      const line = el("i", { class: `guide ${way}` });
      line.style[way === "v" ? "left" : "top"] = `${at}%`;
      board.append(line);
    }
  }
}
