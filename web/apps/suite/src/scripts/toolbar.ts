import { SAVED } from "../lib/files";
import { t } from "../lib/i18n";
import { search } from "../lib/tasks";
import { taskLink, walk } from "./tasks";
import { $ } from "./ui";

const button = $<HTMLButtonElement>("#tools");
const menu = $("#tools-menu");
const find = $<HTMLInputElement>("#tools-find");
const found = $("#tools-found");

function filter() {
  const asked = find.value.trim();
  const tasks = asked ? search(asked, t) : [];
  // The page may be this same one, so the menu has to close by itself.
  found.replaceChildren(...tasks.slice(0, 12).map((task) => taskLink(task, "mi", 36, () => open(false))));
  $("#tools-all").hidden = !!asked;
  found.hidden = !tasks.length;
  $("#tools-none").hidden = !asked || tasks.length > 0;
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
walk(find, found);
document.addEventListener("pointerdown", (event) => {
  if (!menu.hidden && !(event.target as Element).closest(".switch")) open(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || menu.hidden) return;
  open(false);
  button.focus();
});

// What can be done next with a file that was just downloaded.
addEventListener(SAVED, (event) => void import("./next").then(({ offer }) => offer((event as CustomEvent<File[]>).detail), console.error));
