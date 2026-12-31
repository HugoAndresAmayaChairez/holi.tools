import { t } from "../lib/i18n";
import { leave } from "../lib/pass";
import { fileKind, tasksAfter } from "../lib/tasks";
import { taskLink } from "./tasks";
import { $, el, line, toast } from "./ui";

/** Files saved one after another count as one download. */
const TOGETHER = 1500;
let files: File[] = [];
let last = 0;
let closed = false;
let busy = false;
let box: HTMLElement | undefined;

async function go(event: MouseEvent, link: HTMLAnchorElement): Promise<void> {
  event.preventDefault();
  if (busy) return;
  busy = true;
  try {
    await leave(files);
    location.href = link.href;
  } catch (error) {
    console.error(error);
    toast(t("No pudimos llevar el archivo. Ábrelo desde la herramienta."));
  }
  busy = false;
}
function close(): void {
  closed = true;
  box?.remove();
}
export function offer(saved: File[]): void {
  const now = Date.now();
  files = now - last < TOGETHER ? [...files, ...saved] : saved;
  last = now;
  box?.remove();
  const tasks = tasksAfter(files.map(fileKind), $(".bar").dataset.tool!);
  // Whoever closed it once does not want it again on this visit.
  if (closed || !tasks.length) return;
  const name = files.length > 1 ? t("{0} archivos", files.length) : files[0].name;
  box = el("section", { class: "next", "aria-label": t("Descargado. ¿Qué sigue?") },
    el("header", {}, el("b", {}, t("Descargado. ¿Qué sigue?")), el("button", { type: "button", class: "icon", "aria-label": t("Cerrar sugerencias"), onclick: close }, line("M6 6l12 12M18 6 6 18"))),
    el("p", {}, t("Seguir con {0}", name)),
    ...tasks.map((task) => taskLink(task, "mi", 36, (event, link) => void go(event, link), task.id === "drop-files" ? t("Pasarlo a otro equipo") : undefined)));
  document.body.append(box);
}
