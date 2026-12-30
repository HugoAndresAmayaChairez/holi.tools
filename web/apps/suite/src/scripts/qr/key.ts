import { t } from "../../lib/i18n";
import { DEFAULT_DESIGN } from "../../lib/qr/design";
import { changeKey, explain, forgetKey, markKept, myKey } from "../../lib/qr/live";
import { saveFile } from "../../lib/files";
import { $, el, toast } from "../ui";
import { confirmDialog, openDialog } from "./dialog";
import { thumbnail } from "./thumb";

export async function copy(text: string, done: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
    return true;
  } catch {
    toast(t("No se pudo copiar. Selecciónalo y cópialo a mano."));
    return false;
  }
}

/** Opens Mis códigos on another device with this key. It goes after the #, which is never sent to a server. */
const passUrl = () => {
  const url = new URL($<HTMLAnchorElement>('.tabs [data-page="codes"]').href);
  url.hash = `key=${myKey()}`;
  return url.href;
};

/** The key and everything that can be done with it. `first` is right after it was made. */
export function openKey(first: boolean, changed: () => void = () => {}): void {
  const key = myKey();
  const kept = () => {
    markKept();
    changed();
  };
  const box = openDialog(
    first ? t("Guarda tu clave") : t("Mi clave"),
    el("p", {}, t("Con esta clave editas tus códigos y tus páginas desde cualquier equipo. No la podemos recuperar: si la pierdes, tus códigos siguen funcionando, pero ya no los podrás cambiar.")),
    el("output", { class: "key" }, key),
    el(
      "div",
      { class: "two" },
      el("button", { type: "button", class: "quiet", onclick: async () => (await copy(key, t("Clave copiada"))) && kept() }, t("Copiar")),
      el(
        "button",
        {
          type: "button",
          class: "quiet",
          onclick: async () => {
            const text = `${t("Tu clave de Holi QR")}\n\n${key}\n\n${t("Ábrela en otro equipo con este enlace. No lo compartas: quien lo tenga puede cambiar tus códigos.")}\n${passUrl()}\n`;
            await saveFile(`${t("clave-holi-qr")}.txt`, new Blob([text], { type: "text/plain" }));
            kept();
          },
        },
        t("Descargar"),
      ),
    ),
    el(
      "details",
      { ontoggle: (event: Event) => {
        const place = $(".pass", event.target as Element);
        if (!place.childElementCount) place.append(thumbnail({ kind: "url", data: { url: passUrl() }, design: { ...DEFAULT_DESIGN, label: "none" } }));
      } },
      el("summary", {}, t("Pasarla a otro equipo")),
      el("p", {}, t("Escanea este código con tu otro equipo. Hazlo a solas: quien lo escanee podrá cambiar tus códigos.")),
      el("div", { class: "pass" }),
    ),
    first ? "" : el(
      "details",
      {},
      el("summary", {}, t("Cambiarla o quitarla")),
      el("p", {}, t("Si alguien más la vio, cámbiala. La anterior deja de servir y tus códigos no cambian.")),
      el(
        "div",
        { class: "two" },
        el("button", { type: "button", class: "quiet", onclick: async () => {
          try {
            await changeKey();
            box.close();
            changed();
            openKey(true, changed);
          } catch (error) {
            toast(explain(error));
          }
        } }, t("Cambiar la clave")),
        el("button", { type: "button", class: "quiet danger", onclick: async () => {
          box.close();
          if (!(await confirmDialog(t("¿Quitar la clave de este navegador?"), t("Tus códigos editables y sus borradores se quitan de este navegador. Los códigos siguen funcionando, y para volver a editarlos necesitarás la clave."), t("Quitar")))) return;
          forgetKey();
          changed();
        } }, t("Quitar de aquí")),
      ),
    ),
    el("button", { type: "button", class: "go", onclick: () => box.close() }, el("span", {}, first ? t("Ya la guardé") : t("Listo"))),
  );
  if (first) $(".go", box).addEventListener("click", kept);
}
