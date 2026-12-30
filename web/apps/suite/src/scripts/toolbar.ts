import { matches, TOOLS } from "../lib/tools";
import { $ } from "./ui";

const button = $<HTMLButtonElement>("#tools");
const menu = $("#tools-menu");
const find = $<HTMLInputElement>("#tools-find");
const entries = [...menu.querySelectorAll<HTMLElement>("[data-tool]")];

function filter() {
  let shown = 0;
  for (const entry of entries) {
    const tool = TOOLS.find((item) => item.id === entry.dataset.tool);
    entry.hidden = !tool || !matches(tool, find.value);
    if (!entry.hidden) shown++;
  }
  $("#tools-none").hidden = shown > 0;
}
function open(on: boolean) {
  menu.hidden = !on;
  button.setAttribute("aria-expanded", String(on));
  if (!on) return;
  find.value = "";
  filter();
  find.focus();
}
button.addEventListener("click", () => open(menu.hidden));
find.addEventListener("input", filter);
find.addEventListener("keydown", (event) => {
  if (event.key === "Enter") entries.find((entry) => !entry.hidden && entry.matches("a"))?.click();
});
document.addEventListener("pointerdown", (event) => {
  if (!menu.hidden && !(event.target as Element).closest(".switch")) open(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || menu.hidden) return;
  open(false);
  button.focus();
});
