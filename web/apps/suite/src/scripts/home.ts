import { count, t } from "../lib/i18n";
import { leave, sweepOld } from "../lib/pass";
import { fileKind, search, tasksFor, type Task } from "../lib/tasks";
import { taskLink, walk } from "./tasks";
import { $ } from "./ui";

/** The eye follows the pointer anywhere on the page. */
const word = $<SVGSVGElement>("#word");
const pupil = $<SVGGElement>("#pupil");
const EYE = { x: 640, y: 301, width: 1202 };
addEventListener("pointermove", ({ clientX, clientY }) => {
  const box = word.getBoundingClientRect();
  const scale = EYE.width / box.width;
  const x = (clientX - box.left) * scale - EYE.x;
  const y = (clientY - box.top) * scale - EYE.y;
  const far = Math.hypot(x, y) || 1;
  const reach = Math.min(46, far / 5);
  pupil.style.transform = `translate(${(x / far) * reach}px, ${(y / far) * reach}px)`;
});

/* ---------- what do you need to do? ---------- */
const home = $("#home");
const find = $<HTMLInputElement>("#find");
const found = $("#found");
let files: File[] = [];

/** With files in hand, they travel to the tool before the page changes. */
async function carry(event: MouseEvent, link: HTMLAnchorElement) {
  if (!files.length) return;
  event.preventDefault();
  if (home.dataset.busy) return;
  home.dataset.busy = "yes";
  link.classList.add("going");
  try {
    await leave(files);
  } catch (error) {
    console.error(error);
    $("#found-count").classList.remove("sr");
    $("#found-count").textContent = t("No pudimos llevar el archivo. Ábrelo desde la herramienta.");
    await new Promise((resolve) => setTimeout(resolve, 2200));
  }
  delete home.dataset.busy;
  link.classList.remove("going");
  location.href = link.href;
}
function draw() {
  const asked = find.value.trim();
  const fits = files.length ? tasksFor(files.map(fileKind)) : null;
  let tasks: Task[] = asked ? search(asked, t) : fits ?? [];
  if (asked && fits) tasks = tasks.filter((task) => fits.includes(task));
  const searching = !!asked || !!fits;
  found.replaceChildren(...tasks.map((task) => taskLink(task, "hit", 44, (event, link) => void carry(event, link))));
  found.hidden = !tasks.length;
  $("#chips").hidden = $("#tools").hidden = searching;
  $("#nothing").hidden = !searching || tasks.length > 0;
  $("#find-help").hidden = !!fits;
  $("#given").hidden = !fits;
  if (fits) {
    const name = files.length > 1 ? t("{0} y {1} más", files[0].name, files.length - 1) : files[0].name;
    $("#given-name").textContent = t("¿Qué quieres hacer con {0}?", name);
  }
  $("#found-count").classList.add("sr");
  $("#found-count").textContent = searching ? count(tasks.length, "{0} resultado", "{0} resultados") : "";
}
function give(next: File[]) {
  files = next;
  find.value = "";
  draw();
  if (files.length) $("#finder").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
find.addEventListener("input", draw);
walk(find, found);
$<HTMLInputElement>("#files").addEventListener("change", ({ target }) => {
  const input = target as HTMLInputElement;
  const chosen = [...(input.files ?? [])];
  input.value = "";
  if (chosen.length) give(chosen);
});
$("#given-none").addEventListener("click", () => {
  give([]);
  find.focus();
});
addEventListener("paste", (event) => {
  const pasted = [...(event.clipboardData?.files ?? [])];
  if (pasted.length) give(pasted);
});
addEventListener("dragover", (event) => {
  event.preventDefault();
  home.classList.add("over");
});
addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) home.classList.remove("over");
});
addEventListener("drop", (event) => {
  event.preventDefault();
  home.classList.remove("over");
  const dropped = [...(event.dataTransfer?.files ?? [])];
  if (dropped.length) give(dropped);
});
// The browser keeps what was typed when someone comes back.
if (find.value) draw();
void sweepOld().catch(() => undefined);
