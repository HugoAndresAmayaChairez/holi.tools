import { familyOf } from "../lib/families";
import { SAVED } from "../lib/files";
import { LANG, t } from "../lib/i18n";
import { pathOf, type PageId } from "../lib/site";
import { search } from "../lib/tasks";
import { cameFrom, taskLink, walk } from "./tasks";
import { $ } from "./ui";

const button = $<HTMLButtonElement>("#tools");
const menu = $("#tools-menu");
const find = $<HTMLInputElement>("#tools-find");
const found = $("#tools-found");

/* Someone who came from Compress goes back to Compress, not to the main list of this tool. */
const back = document.querySelector<HTMLAnchorElement>("#back");
if (back) {
  const family = familyOf(back.dataset.page as PageId, cameFrom())!;
  back.href = pathOf(family.page, LANG);
  back.setAttribute("aria-label", t("Volver a {0}", t(family.name)));
  $("span", back).textContent = t(family.name);
}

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
button.addEventListener("click", () => open(!!menu.hidden));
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
