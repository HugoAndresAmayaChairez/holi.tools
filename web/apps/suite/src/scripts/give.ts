import { listOf } from "../lib/families";
import { LANG, t } from "../lib/i18n";
import { leave } from "../lib/pass";
import { pathOf } from "../lib/site";
import { fileKind, TASKS } from "../lib/tasks";
import { cameFrom } from "./tasks";
import { $ } from "./ui";

/** Takes files on the page of one task, or in a guide, and opens the tool with them. */
const box = $("#give");
const kinds = box.dataset.kinds?.split(",");
const input = document.querySelector<HTMLInputElement>("#give-files");

// Someone who came from Compress goes back to Compress, as in the tools.
const up = document.querySelector<HTMLAnchorElement>("#up[data-task]");
if (up) {
  const list = listOf(TASKS.filter((task) => task.id === up.dataset.task), cameFrom())!;
  up.href = pathOf(list.page, LANG);
  up.textContent = t(list.name);
}

async function take(all: File[]): Promise<void> {
  if (!all.length || box.dataset.busy) return;
  const files = all.filter((file) => kinds!.includes(fileKind(file)) || (kinds!.includes("chat") && /\.(zip|txt)$/i.test(file.name)));
  $("#give-wrong").textContent = files.length ? "" : t("Ese archivo no sirve para esto. Elige otro o búscale otra tarea.");
  if (!files.length) return;
  box.dataset.busy = "yes";
  try {
    await leave(files);
  } catch (error) {
    console.error(error);
    $("#give-wrong").textContent = t("No pudimos llevar el archivo. Ábrelo en la siguiente página.");
    await new Promise((resolve) => setTimeout(resolve, 2200));
  }
  delete box.dataset.busy;
  location.href = box.dataset.to!;
}

if (input) {
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])];
    input.value = "";
    void take(files);
  });
  addEventListener("paste", (event) => void take([...(event.clipboardData?.files ?? [])]));
  addEventListener("dragover", (event) => {
    event.preventDefault();
    box.classList.add("over");
  });
  addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) box.classList.remove("over");
  });
  addEventListener("drop", (event) => {
    event.preventDefault();
    box.classList.remove("over");
    void take([...(event.dataTransfer?.files ?? [])]);
  });
}
