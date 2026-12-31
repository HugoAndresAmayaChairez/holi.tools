import type { FamilyId } from "../lib/families";
import { LANG, t } from "../lib/i18n";
import { leave } from "../lib/pass";
import { linkOf, toolOf, type Task } from "../lib/tasks";
import { nameOf, type Tool } from "../lib/tools";
import { drawing, el } from "./ui";

export function glyph(tool: Tool, size: number): SVGSVGElement {
  const white = tool.color === "#ffffff";
  const art = drawing("0 0 24 24", `<rect width="24" height="24" rx="7" fill="${white ? "#17151f" : tool.color}"/>${tool.glyph}`, size);
  art.style.color = white ? "#fff" : tool.ink;
  return art;
}
/** A task as a link to the page that does it. */
export function taskLink(task: Task, className: string, size: number, go?: (event: MouseEvent, link: HTMLAnchorElement) => void, name = t(task.name)): HTMLAnchorElement {
  const tool = toolOf(task);
  const link = el("a", { class: className, href: linkOf(task, LANG) }, glyph(tool, size), el("span", {}, el("b", {}, name), el("span", {}, nameOf(tool, LANG))));
  if (go) link.addEventListener("click", (event) => go(event, link));
  return link;
}
/** With files in hand, they travel to the tool before the page changes. `say` tells what went wrong. */
export async function carry(event: MouseEvent, link: HTMLAnchorElement, files: File[], say: HTMLElement): Promise<void> {
  if (!files.length) return;
  event.preventDefault();
  if (document.body.dataset.busy) return;
  document.body.dataset.busy = "yes";
  link.classList.add("going");
  try {
    await leave(files);
  } catch (error) {
    console.error(error);
    say.classList.remove("sr");
    say.textContent = t("No pudimos llevar el archivo. Ábrelo desde la herramienta.");
    await new Promise((resolve) => setTimeout(resolve, 2200));
  }
  delete document.body.dataset.busy;
  link.classList.remove("going");
  // A list may lead to the page of a task, but only the tool can take the files.
  location.href = link.dataset.to ?? link.href;
}

/* The last list this tab showed, so a tool can go back to it. */
const FROM = "holi.from";
export function comeFrom(id: FamilyId | ""): void {
  try {
    sessionStorage.setItem(FROM, id);
  } catch {
    // Without storage, "back" goes to the main list of the tool.
  }
}
export function cameFrom(): string | null {
  try {
    return sessionStorage.getItem(FROM);
  } catch {
    return null;
  }
}
/** Arrow keys move between a search box and its results. */
export function walk(box: HTMLInputElement, list: HTMLElement): void {
  const step = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const stops = [box, ...list.querySelectorAll<HTMLElement>("a")];
    const at = stops.indexOf(document.activeElement as HTMLInputElement);
    const next = stops[at + (event.key === "ArrowDown" ? 1 : -1)];
    if (at < 0 || !next) return;
    event.preventDefault();
    next.focus();
  };
  box.addEventListener("keydown", step);
  list.addEventListener("keydown", step);
  box.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) list.querySelector<HTMLElement>("a")?.click();
  });
}
