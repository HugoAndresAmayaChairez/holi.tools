import { count, LANG, t } from "../lib/i18n";
import type { FamilyId } from "../lib/families";
import { sweepOld } from "../lib/pass";
import { fileKind, linkOf, TASKS, type FileKind } from "../lib/tasks";
import { carry, comeFrom } from "./tasks";
import { $ } from "./ui";

const page = $("#family");
const links = [...document.querySelectorAll<HTMLAnchorElement>("#family-tasks a")];
const note = $("#found-count");
let files: File[] = [];

// Old addresses like /video/#gif now arrive here: they go on to the tool.
const asked = location.hash.slice(1);
const old = asked && TASKS.find((task) => task.start === asked && task.tool === page.dataset.id);
if (old) location.replace(linkOf(old, LANG));
comeFrom(page.dataset.id as FamilyId);
addEventListener("pageshow", () => comeFrom(page.dataset.id as FamilyId));

function draw() {
  const kinds = files.map(fileKind);
  let shown = 0;
  for (const link of links) {
    const takes = (link.dataset.files ?? "").split(" ") as FileKind[];
    const fits = kinds.every((kind) => takes.includes(kind));
    link.parentElement!.hidden = !fits;
    if (fits) shown++;
  }
  $("#given").hidden = !files.length;
  $("#nothing").hidden = shown > 0;
  if (!files.length) return void (note.textContent = "");
  $("#given-name").textContent = files.length > 1 ? t("{0} y {1} más", files[0].name, files.length - 1) : files[0].name;
  note.classList.add("sr");
  note.textContent = count(shown, "{0} resultado", "{0} resultados");
}
function give(next: File[]) {
  files = next;
  draw();
}
for (const link of links) link.addEventListener("click", (event) => void carry(event, link, files, note));
$<HTMLInputElement>("#files").addEventListener("change", ({ target }) => {
  const input = target as HTMLInputElement;
  const chosen = [...(input.files ?? [])];
  input.value = "";
  if (chosen.length) give(chosen);
});
$("#given-none").addEventListener("click", () => give([]));
addEventListener("paste", (event) => {
  const pasted = [...(event.clipboardData?.files ?? [])];
  if (pasted.length) give(pasted);
});
addEventListener("dragover", (event) => {
  event.preventDefault();
  page.classList.add("over");
});
addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) page.classList.remove("over");
});
addEventListener("drop", (event) => {
  event.preventDefault();
  page.classList.remove("over");
  const dropped = [...(event.dataTransfer?.files ?? [])];
  if (dropped.length) give(dropped);
});
void sweepOld().catch(() => undefined);
