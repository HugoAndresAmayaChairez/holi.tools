import { t } from "../../lib/i18n";
import { el } from "../ui";

/** A question or a panel over the page. Escape and the buttons close it. */
export function openDialog(title: string, ...inside: (Node | string)[]): HTMLDialogElement {
  const box = el("dialog", { class: "dialog", "aria-label": title }, el("h2", {}, title), ...inside);
  box.addEventListener("close", () => box.remove());
  document.querySelector(".app")!.append(box);
  box.showModal();
  return box;
}

/** Ask before something that cannot be undone. */
export function confirmDialog(title: string, text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    const box = openDialog(
      title,
      el("p", {}, text),
      el(
        "div",
        { class: "two" },
        el("button", { type: "button", class: "quiet", onclick: () => box.close() }, t("Cancelar")),
        el("button", { type: "button", class: "quiet danger", onclick: () => { resolve(true); box.close(); } }, action),
      ),
    );
    box.addEventListener("close", () => resolve(false));
  });
}
