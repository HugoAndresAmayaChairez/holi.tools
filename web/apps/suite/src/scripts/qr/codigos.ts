import { count, LOCALE, t } from "../../lib/i18n";
import { kindOf } from "../../lib/qr/content";
import { loadEngine } from "../../lib/qr/engine";
import * as library from "../../lib/qr/library";
import type { Saved } from "../../lib/qr/library";
import { FONT_URL, OPEN_KEY } from "../../lib/qr/tabs";
import { saveFile } from "../../lib/files";
import { plain } from "../../lib/tools";
import { $, el, toast } from "../ui";
import { thumbnail } from "./thumb";

let codes: Saved[] = [];
let folder = "";
let picked = "";
const query = $<HTMLInputElement>("#find");

const day = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" });
const content = (code: Saved) => {
  const kind = kindOf(code.kind);
  return kind.id === "wifi" ? (code.data.ssid ?? "") : (code.data[kind.fields[0].id] ?? "");
};

function openIn(id: string) {
  sessionStorage.setItem(OPEN_KEY, id);
  $<HTMLAnchorElement>('.tabs [data-page="qr"]').click();
}
document.addEventListener("click", (event) => {
  if ((event.target as Element).closest("[data-new]")) sessionStorage.setItem(OPEN_KEY, "");
});

async function change(code: Saved, note = "") {
  await library.put({ ...code, updated: Date.now() });
  await load();
  if (note) toast(note);
}

function folders() {
  const names = [...new Set(codes.map((code) => code.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, LOCALE));
  if (folder && !names.includes(folder)) folder = "";
  const row = (name: string, value: string, count: number) =>
    el(
      "button",
      { type: "button", class: "fil", "aria-pressed": value === folder, onclick: () => { folder = value; draw(); } },
      name,
      el("span", {}, String(count)),
    );
  $("#folders").replaceChildren(
    row(t("Todos"), "", codes.length),
    ...names.map((name) => row(name, name, codes.filter((code) => code.folder === name).length)),
  );
  return names;
}

function detail(names: string[]) {
  const box = $("#detail");
  const code = codes.find((item) => item.id === picked);
  box.hidden = !code;
  $("#shell").style.gridTemplateColumns = code ? "" : "236px minmax(0, 1fr)";
  if (code) $("#shell").style.gridTemplateColumns = innerWidth > 1100 ? "236px minmax(0, 1fr) 340px" : "";
  if (!code) return;
  const name = el("input", {
    value: code.name,
    maxLength: 80,
    autocomplete: "off",
    onchange: () => void change({ ...code, name: name.value.trim() || code.name }, t("Nombre cambiado")),
  });
  const place = el("input", {
    value: code.folder,
    maxLength: 40,
    placeholder: t("Sin carpeta"),
    autocomplete: "off",
    onchange: () => void change({ ...code, folder: place.value.trim() }, place.value.trim() ? t("Movido a {0}", place.value.trim()) : t("Fuera de carpetas")),
  });
  place.setAttribute("list", "names");
  box.replaceChildren(
    el("div", { class: "big" }, thumbnail(code)),
    el(
      "div",
      { class: "sec" },
      el("label", { class: "field" }, t("Nombre"), name),
      el("label", { class: "field" }, t("Carpeta"), place),
      el("datalist", { id: "names" }, ...names.map((item) => el("option", { value: item }))),
    ),
    el(
      "div",
      { class: "sec" },
      el("h2", {}, kindOf(code.kind).name),
      el("p", { class: "note found" }, content(code)),
      el("p", { class: "note" }, t("Guardado el {0}", day.format(code.created))),
    ),
    el(
      "div",
      { class: "sec foot" },
      el(
        "div",
        { class: "two" },
        el("button", { type: "button", class: "quiet", onclick: () => void duplicate(code) }, t("Duplicar")),
        el("button", { type: "button", class: "quiet danger", onclick: () => void erase(code) }, t("Eliminar")),
      ),
      el("button", { type: "button", class: "go press", onclick: () => openIn(code.id) }, el("b"), el("span", {}, t("Editar y exportar"))),
    ),
  );
}

async function duplicate(code: Saved) {
  const { kind, data, design } = code;
  const copy = library.create({ kind, data, design, folder: code.folder, name: t("{0} (copia)", code.name).slice(0, 80) });
  picked = copy.id;
  await library.put(copy);
  await load();
  toast(t("Copia creada"));
}
async function erase(code: Saved) {
  await library.remove(code.id);
  picked = "";
  await load();
  toast(t("Se eliminó «{0}»", code.name), { name: t("Deshacer"), run: () => void library.put(code).then(load) });
}

function draw() {
  const names = folders();
  const words = plain(query.value);
  const shown = codes.filter(
    (code) => (!folder || code.folder === folder) && plain(`${code.name} ${content(code)} ${kindOf(code.kind).name}`).includes(words),
  );
  $("#heading").textContent = folder || t("Mis códigos");
  $("#rows").replaceChildren(
    ...shown.map((code) =>
      el(
        "button",
        {
          type: "button",
          class: "row",
          "aria-pressed": code.id === picked,
          onclick: () => {
            picked = code.id;
            draw();
            if (innerWidth <= 1100) $("#detail").scrollIntoView({ behavior: "smooth", block: "start" });
          },
        },
        thumbnail(code, true),
        el("span", {}, el("b", {}, code.name), el("span", {}, kindOf(code.kind).name)),
        el("span", { class: "o" }, el("span", {}, content(code))),
        el("span", { class: "o" }, day.format(code.updated)),
      ),
    ),
  );
  if (!shown.length) {
    $("#rows").append(
      codes.length
        ? el("div", { class: "void" }, el("span", {}, t("Ningún código coincide.")))
        : el(
            "div",
            { class: "void" },
            el("b", {}, t("Aquí van tus códigos")),
            el("span", {}, t("Crea uno y toca Guardar para tenerlo siempre a la mano.")),
            el("a", { class: "new press", href: $<HTMLAnchorElement>(".new").getAttribute("href"), "data-new": "" }, t("Crear el primero")),
          ),
    );
  }
  $<HTMLButtonElement>("#backup").disabled = !codes.length;
  detail(names);
}

async function load() {
  codes = await library.list();
  draw();
}

query.addEventListener("input", draw);
$("#backup").addEventListener("click", async () => {
  try {
    await saveFile(`${t("respaldo-holi-qr")}.json`, library.toBackup(codes));
  } catch (error) {
    console.error(error);
    toast(t("No se pudo descargar el respaldo."));
  }
});
$<HTMLInputElement>("#restore").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  let found: Saved[];
  try {
    found = library.fromBackup(await file.text());
  } catch {
    toast(t("Ese archivo no es un respaldo de Holi QR."));
    return;
  }
  // Keep whichever copy was edited last.
  const newer = found.filter((code) => (codes.find((item) => item.id === code.id)?.updated ?? 0) < code.updated);
  await library.put(...newer);
  await load();
  toast(newer.length ? count(newer.length, "{0} código agregado", "{0} códigos agregados") : t("Ya tenías todos esos códigos"));
});

loadEngine(FONT_URL)
  .then(load)
  .catch((error) => {
    console.error(error);
    $("#rows").replaceChildren(
      el("div", { class: "void" }, el("b", {}, t("No pudimos abrir tus códigos")), el("span", {}, t("Este navegador bloquea el guardado, por ejemplo en una ventana privada."))),
    );
  });
