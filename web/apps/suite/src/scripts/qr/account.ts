import { t } from "../../lib/i18n";
import { $, el, store, toast } from "../ui";
import { LIVE_KEY, OPEN_KEY } from "../../lib/qr/tabs";
import { openDialog } from "./dialog";

/**
 * How signing in with Google will look. Only test versions include it: nothing is
 * connected, nobody is identified and the key is still what protects the codes.
 */
const DEMO = "holi.qr.account.preview";

export const inPreview = (): boolean => store.read<boolean>(DEMO) === true;

function set(on: boolean) {
  store.write(DEMO, on);
  paint();
  dispatchEvent(new Event("holi:account"));
}

function paint() {
  const button = document.querySelector("#account");
  if (button) button.textContent = inPreview() ? t("Tu cuenta") : t("Entrar");
}

/** Goes to a new one, not to the last one that was open. */
const go = (page: "qr" | "pages", text: string, look: string) =>
  el(
    "a",
    {
      class: look,
      href: $<HTMLAnchorElement>(`.tabs [data-page="${page}"]`).getAttribute("href"),
      onclick: () => {
        sessionStorage.setItem(OPEN_KEY, "");
        if (page === "qr") sessionStorage.setItem(LIVE_KEY, "1");
      },
    },
    el("span", {}, text),
  );

export function openAccount(): void {
  if (inPreview()) return account();
  const box = openDialog(
    t("Entra a Holi"),
    el("p", {}, t("Con tu cuenta, tus códigos editables y tus páginas se mantienen con el tiempo y los abres en cualquier equipo, sin guardar una clave.")),
    el("button", { type: "button", class: "google", onclick: () => { box.close(); set(true); account(); } }, t("Continuar con Google")),
    el("p", { class: "not-yet" }, t("Vista previa: Google todavía no está conectado. Este botón solo enseña cómo se verá y no envía nada.")),
    el("p", {}, t("Los códigos fijos no necesitan cuenta.")),
    el("button", { type: "button", class: "quiet", onclick: () => box.close() }, t("Cancelar")),
  );
}

function account() {
  const box = openDialog(
    t("Ya tienes tu cuenta"),
    el("div", { class: "who" }, el("i", { "aria-hidden": "true" }, "E"), el("b", {}, t("Cuenta de ejemplo")), el("span", { class: "tag" }, t("Sin conectar"))),
    el("p", {}, t("Ahora puedes crear códigos QR que se mantienen con el tiempo: los imprimes una vez y cambias a dónde llevan cuando quieras.")),
    go("qr", t("Crear un código editable"), "go"),
    go("pages", t("Crear una página"), "quiet"),
    el("p", { class: "not-yet" }, t("Es una vista previa. Los códigos que hagas sí funcionan, pero los protege la clave guardada en este navegador, no esta cuenta.")),
    el("button", { type: "button", class: "link", onclick: () => { box.close(); set(false); toast(t("Saliste de la cuenta de ejemplo")); } }, t("Salir")),
  );
}

document.querySelector("#account")?.addEventListener("click", openAccount);
paint();
