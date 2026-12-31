import { LANG, t } from "../lib/i18n";
import { askAgents, explain, letIn, myKey, useKey } from "../lib/qr/live";
import { pathOf } from "../lib/site";
import { $, el } from "./ui";

/** The request, sealed by the server. It ends by itself, so it can stay in the address. */
const request = location.hash.slice(1);
const show = (...parts: Parameters<ParentNode["replaceChildren"]>) => $("#ask").replaceChildren(...parts);
const guide = () => el("p", {}, el("a", { href: pathOf("agents", LANG) }, t("Ver cómo conectar uno")));
const fail = (error: unknown) => show(el("h1", {}, t("No hay nada que permitir")), el("p", { class: "lead" }, explain(error)), guide());

function leave(to: string): void {
  show(el("h1", {}, t("Ya puedes volver a tu asistente")), el("p", { class: "lead" }, t("Si no se abrió solo, regresa a la app donde empezaste.")));
  location.assign(to);
}

function ask({ name, place, local }: { name: string; place: string; local: boolean }): void {
  const status = el("p", { class: "status", role: "status" });
  const run = (job: () => Promise<void>) => async (event: Event) => {
    event.preventDefault();
    const buttons = [...$("#ask").querySelectorAll("button")];
    buttons.forEach((button) => (button.disabled = true));
    try {
      await job();
    } catch (error) {
      status.textContent = explain(error);
    }
    buttons.forEach((button) => (button.disabled = false));
  };
  const typed = el("input", { class: "key-in", autocomplete: "off", spellcheck: false, placeholder: "HOLI-…", "aria-label": t("Clave") });
  const other = el("form", { onsubmit: run(async () => {
    const links = await useKey(typed.value);
    start.remove();
    status.textContent = t("Listo. Encontramos {0} de tus códigos.", links.length);
  }) }, el("p", {}, t("Ahí abre Mis códigos, copia tu clave y pégala aquí.")), typed, el("button", { type: "submit", class: "act" }, t("Usar esta clave")));
  const start = el("div", {},
    el("p", {}, t("En este navegador todavía no hay códigos editables. Si aceptas, empezarás con una lista nueva que verás en Mis códigos.")),
    el("details", {}, el("summary", {}, t("Ya tengo códigos en otro equipo")), other),
  );
  show(
    el("h1", {}, t("¿Dejas que {0} use tus códigos?", name || t("esta app"))),
    el("ul", {},
      el("li", {}, t("Podrá ver tus códigos editables, tus páginas y sus visitas.")),
      el("li", {}, t("Podrá crear códigos y páginas, cambiar a dónde llevan y pausarlos.")),
      el("li", {}, t("No podrá eliminarlos ni ver tu clave.")),
    ),
    el("p", { class: "place" }, local ? t("Lo pide un programa de este equipo. Acepta solo si acabas de conectarlo tú.") : t("Al aceptar irás a {0}. Si no reconoces ese sitio, no aceptes.", place)),
    ...(myKey() ? [] : [start]),
    el("div", { class: "answers" },
      el("button", { type: "button", class: "act main", onclick: run(async () => leave(await letIn(request))) }, t("Permitir")),
      el("button", { type: "button", class: "act", onclick: run(async () => leave((await askAgents<{ to: string }>({ request, answer: "no" })).to)) }, t("No permitir")),
    ),
    status,
  );
}

// Changing the language must not lose the request.
document.querySelectorAll<HTMLAnchorElement>("a[data-lang]").forEach((link) => (link.hash = request));

if (request) askAgents<Parameters<typeof ask>[0]>({ request }).then(ask, fail);
else show(el("h1", {}, t("No hay nada que permitir")), el("p", { class: "lead" }, t("Esta página se abre cuando conectas un asistente con Holi.")), guide());
