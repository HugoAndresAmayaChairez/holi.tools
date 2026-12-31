import { t } from "../lib/i18n";
/** Small DOM helpers shared by the workspaces. */
export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};

type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Create an element. Text always lands as text, never as markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith("on")) made.addEventListener(key.slice(2), value as EventListener);
    else if (key === "class" || key.includes("-") || key === "role" || key === "for") made.setAttribute(key, String(value));
    else Object.assign(made, { [key]: value });
  }
  made.append(...children.filter((child): child is Node | string => !!child || child === ""));
  return made;
}

/** An SVG drawn by our own code. */
export function drawing(viewBox: string, inner: string, size?: number): SVGSVGElement {
  const holder = document.createElement("template");
  const box = size ? ` width="${size}" height="${size}"` : "";
  holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="${viewBox}"${box}>${inner}</svg>`;
  return holder.content.firstElementChild as SVGSVGElement;
}
export const line = (d: string, size = 20) =>
  drawing("0 0 24 24", `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`, size);

export interface Seg {
  set(value: string): void;
}
export function bindSeg(id: string, change: (value: string) => void): Seg {
  const root = $(`#${id}`);
  const buttons = [...root.querySelectorAll("button")];
  const set = (value: string) => {
    buttons.forEach((button, at) => {
      const on = button.value === value;
      button.setAttribute("aria-pressed", String(on));
      if (on) root.style.setProperty("--i", String(at));
    });
  };
  buttons.forEach((button) =>
    button.addEventListener("click", () => {
      set(button.value);
      change(button.value);
    }),
  );
  return { set };
}

export function bindToggle(id: string, change: (on: boolean) => void): (on: boolean) => void {
  const button = $<HTMLButtonElement>(`#${id}`);
  const set = (on: boolean) => button.setAttribute("aria-checked", String(on));
  button.addEventListener("click", () => {
    const on = button.getAttribute("aria-checked") !== "true";
    set(on);
    change(on);
  });
  return set;
}

let hide = 0;
export function toast(text: string, action?: { name: string; run(): void }): void {
  const box = $("#toast");
  box.replaceChildren(
    el("span", {}, text),
    action &&
      el("button", { type: "button", onclick: () => { box.classList.remove("on"); action.run(); } }, action.name) || "",
  );
  box.classList.add("on");
  clearTimeout(hide);
  hide = window.setTimeout(() => box.classList.remove("on"), action ? 7000 : 3500);
}

/** Run a job behind a main button, with its progress and result on the button. */
export async function work(button: HTMLButtonElement, done: string, job: () => Promise<void>): Promise<void> {
  if (button.dataset.state === "run") return;
  const label = $("span", button);
  const before = label.textContent ?? "";
  button.dataset.state = "run";
  label.textContent = t("Preparando…");
  try {
    await job();
    button.dataset.state = "ok";
    label.textContent = done;
  } catch (error) {
    console.error(error);
    button.dataset.state = "bad";
    label.textContent = t("No se pudo, intenta de nuevo");
  }
  setTimeout(() => {
    delete button.dataset.state;
    if ([done, t("No se pudo, intenta de nuevo")].includes(label.textContent ?? "")) label.textContent = before;
    button.dispatchEvent(new CustomEvent("settled"));
  }, 1800);
}

export const store = {
  read<T>(key: string): T | null {
    try {
      const text = localStorage.getItem(key);
      return text ? (JSON.parse(text) as T) : null;
    } catch {
      return null;
    }
  },
  /** False when it could not be kept. */
  write(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      // Private windows and full disks: the page still works, it just forgets.
      return false;
    }
  },
};

/** Kinds of input where the browser has nothing of its own to undo. */
const NOT_TEXT = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

/** True where someone is writing, so the browser's own undo must win. */
export function typing(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type);
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable);
}

/** What can be undone and redone, to put away while another file is on screen. */
export interface Memory<T> {
  past: T[];
  next: T[];
}

/** Undo and redo over whole snapshots; quick edits of one field count as one. */
export class History<T> {
  private past: T[] = [];
  private next: T[] = [];
  private key = "";
  private at = 0;

  constructor(private now: T, private changed: (value: T) => void) {
    const undo = document.querySelector<HTMLButtonElement>("#undo");
    const redo = document.querySelector<HTMLButtonElement>("#redo");
    undo?.addEventListener("click", () => this.undo());
    redo?.addEventListener("click", () => this.redo());
    addEventListener("keydown", (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      if (typing(event.target)) return;
      event.preventDefault();
      if (key === "y" || event.shiftKey) this.redo();
      else this.undo();
    });
  }
  /** Start over from a value, for example when another code is opened. */
  reset(value: T, memory?: Memory<T>): void {
    this.now = value;
    this.past = [...(memory?.past ?? [])];
    this.next = [...(memory?.next ?? [])];
    this.key = "";
    this.buttons();
  }
  save = (): Memory<T> => ({ past: this.past, next: this.next });
  put(value: T, key = ""): void {
    const time = Date.now();
    if (!key || key !== this.key || time - this.at > 1200) {
      this.past.push(this.now);
      if (this.past.length > 100) this.past.shift();
    }
    this.key = key;
    this.at = time;
    this.next = [];
    this.now = value;
    this.buttons();
  }
  private move(from: T[], to: T[]): void {
    const value = from.pop();
    if (value === undefined) return;
    to.push(this.now);
    this.now = value;
    this.key = "";
    this.buttons();
    this.changed(value);
  }
  undo = () => this.move(this.past, this.next);
  redo = () => this.move(this.next, this.past);
  /** Every value that Undo or Redo can still bring back, and the current one. */
  all = (): T[] => [...this.past, this.now, ...this.next];
  private buttons(): void {
    const undo = document.querySelector<HTMLButtonElement>("#undo");
    const redo = document.querySelector<HTMLButtonElement>("#redo");
    if (undo) undo.disabled = !this.past.length;
    if (redo) redo.disabled = !this.next.length;
  }
}
