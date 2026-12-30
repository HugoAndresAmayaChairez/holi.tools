import { CARD_FIELDS, emptyPage, LIMITS, PAGE_CSS, readLink, readPage, renderPage, THEMES, toPublish, type CardField, type Page, type PageKind, type Row } from "@holi/qr-live";
import { LANG, t } from "../../lib/i18n";
import { DEFAULT_DESIGN } from "../../lib/qr/design";
import { loadEngine } from "../../lib/qr/engine";
import * as library from "../../lib/qr/library";
import type { Saved } from "../../lib/qr/library";
import { changeLink, createLink, explain, isKept, linkOf } from "../../lib/qr/live";
import { FONT_URL, OPEN_KEY, PAGE_DRAFT_KEY } from "../../lib/qr/tabs";
import { ACCOUNT_PREVIEW } from "../../lib/site";
import { $, bindSeg, bindToggle, el, History, line, store, toast, work } from "../ui";
import { copy, openKey } from "./key";
import { thumbnail } from "./thumb";

const stored = store.read<{ page: unknown; id?: string; online?: string }>(PAGE_DRAFT_KEY);
let page: Page = stored ? readPage(stored.page) : emptyPage("links", LANG);
let opened: Saved | undefined;
/** The published page as text, to know whether something changed. */
let online = "";

const history = new History(page, (value) => {
  page = value;
  build();
  render();
});
function put(change: Partial<Page>, key = "") {
  page = { ...page, ...change };
  history.put(page, key);
  render();
}

/* ---------- Content ---------- */

const row = (a = "", b = "", c = "", head = false): Row => ({ a, b, c, head });
const EXAMPLE: Record<PageKind, () => Partial<Page>> = {
  links: () => ({ title: "Ana Torres", about: t("Ilustradora"), links: [row(t("Portafolio"), "ejemplo.com"), row(t("Tienda"), "ejemplo.com"), row(t("Escríbeme"), "ana@ejemplo.com")] }),
  menu: () => ({
    title: "La Terraza",
    about: t("Cocina de una a diez de la noche"),
    menu: [row(t("Para comer"), "", "", true), row(t("Tacos de setas"), "$120", t("Tres piezas con salsa macha")), row(t("Enchiladas verdes"), "$145"), row(t("Para beber"), "", "", true), row(t("Agua de jamaica"), "$45")],
  }),
  card: () => ({ title: "Ana Torres", card: { ...emptyPage("card", LANG).card, role: t("Ilustradora"), tel: "+52 55 5010 0199", mail: "ana@ejemplo.com", web: "ejemplo.com" } }),
};
const CARD: Record<CardField, { name: string; type: string; hint: string }> = {
  role: { name: t("Puesto"), type: "text", hint: "" },
  org: { name: t("Empresa"), type: "text", hint: "" },
  tel: { name: t("Teléfono"), type: "tel", hint: t("Con clave de país") },
  wa: { name: "WhatsApp", type: "tel", hint: t("Con clave de país") },
  mail: { name: t("Correo"), type: "email", hint: "" },
  web: { name: t("Sitio web"), type: "url", hint: "https://…" },
  place: { name: t("Dirección"), type: "text", hint: "" },
};

/** The lines of a list, with their own controls. Rebuilt only when their number or order changes. */
function lines(key: "links" | "menu") {
  const list = page[key];
  const set = (at: number, change: Partial<Row>) =>
    put({ [key]: page[key].map((item, n) => (n === at ? { ...item, ...change } : item)) }, `${key}${at}${Object.keys(change)}`);
  const arrange = (next: Row[], focus?: number) => {
    put({ [key]: next });
    build();
    if (focus !== undefined) document.querySelectorAll<HTMLElement>("#rows .line")[focus]?.querySelector("input")?.focus();
  };
  const field = (at: number, part: "a" | "b" | "c", label: string, most: number) =>
    el("input", {
      class: "hex",
      value: page[key][at][part],
      maxLength: most,
      placeholder: label,
      "aria-label": label,
      autocomplete: "off",
      oninput: (event: Event) => set(at, { [part]: (event.target as HTMLInputElement).value }),
    });
  const made = list.map((item, at) => {
    const name = item.head ? t("Nombre de la sección") : key === "menu" ? t("Platillo o producto") : t("Texto del botón");
    const first = field(at, "a", name, LIMITS.name);
    return el(
      "div",
      { class: "line", "data-head": String(item.head) },
      key === "menu" && !item.head ? el("div", { class: "half" }, first, field(at, "b", t("Precio"), LIMITS.price)) : first,
      el("button", { type: "button", class: "icon", disabled: at === 0, "aria-label": t("Subir {0}", item.a || name), title: t("Subir {0}", item.a || name), onclick: () => {
        const next = [...page[key]];
        [next[at - 1], next[at]] = [next[at], next[at - 1]];
        arrange(next, at - 1);
      } }, line("M12 19V5M6 11l6-6 6 6", 18)),
      el("button", { type: "button", class: "icon", "aria-label": t("Quitar {0}", item.a || name), title: t("Quitar"), onclick: () => {
        const before = page;
        arrange(page[key].filter((_, n) => n !== at));
        toast(t("Se quitó «{0}»", item.a || name), { name: t("Deshacer"), run: () => { put(before); build(); } });
      } }, line("M6 6l12 12M18 6L6 18", 18)),
      !item.head && el("div", { class: "wide" }, key === "menu" ? field(at, "c", t("Descripción (opcional)"), LIMITS.note) : field(at, "b", t("Dirección, correo o teléfono"), LIMITS.address)),
    );
  });
  const add = (head: boolean) => arrange([...page[key], row("", "", "", head)], page[key].length);
  const full = list.length >= LIMITS[key];
  $("#rows").replaceChildren(
    el("h2", {}, key === "menu" ? t("Platillos") : t("Enlaces"), el("span", { class: "v" }, String(list.filter((item) => !item.head).length))),
    ...made,
    el(
      "div",
      { class: "two" },
      el("button", { type: "button", class: "quiet", id: "add", disabled: full, onclick: () => add(false) }, key === "menu" ? t("Agregar platillo") : t("Agregar enlace")),
      el("button", { type: "button", class: "quiet", disabled: full, onclick: () => add(true) }, t("Agregar sección")),
    ),
  );
}

/** Rebuild the controls from the page. */
function build() {
  kinds.set(page.kind);
  $("#title-label").textContent = page.kind === "menu" ? t("Nombre del lugar") : t("Nombre");
  $<HTMLInputElement>("#title").value = page.title;
  $<HTMLTextAreaElement>("#about").value = page.about;
  if (page.kind !== "card") return lines(page.kind);
  $("#rows").replaceChildren(
    ...CARD_FIELDS.map((id) =>
      el(
        "label",
        { class: "field" },
        t("{0} (opcional)", CARD[id].name),
        el("input", {
          type: CARD[id].type === "url" ? "text" : CARD[id].type,
          inputMode: CARD[id].type === "url" ? "url" : "",
          value: page.card[id],
          maxLength: LIMITS.field,
          placeholder: CARD[id].hint,
          autocomplete: "off",
          oninput: (event: Event) => put({ card: { ...page.card, [id]: (event.target as HTMLInputElement).value } }, `card-${id}`),
        }),
      ),
    ),
  );
}

/* ---------- Preview ---------- */

const phone = $("#phone").attachShadow({ mode: "open" });
phone.addEventListener("click", (event) => {
  // The preview shows the page; opening its links would lose the work around it.
  if ((event.target as Element).closest("a")) event.preventDefault();
});
const isBlank = () => {
  const { links, menu, card } = toPublish(page);
  return !page.title.trim() && !page.about.trim() && !page.photo && !links.length && !menu.length && !Object.values(card).some(Boolean);
};

function render() {
  const blank = isBlank();
  const shown = blank ? { ...page, ...EXAMPLE[page.kind]() } : page;
  const { bg } = THEMES[page.theme];
  const top = $("#phone").scrollTop;
  phone.innerHTML = `<style>:host{display:block;background:${bg}}${PAGE_CSS}</style>${renderPage(shown, { self: "#", home: "#" })}`;
  $("#phone").scrollTop = top;
  $("#sample").hidden = !blank;

  $("#photo-show").replaceChildren(...(page.photo ? [el("img", { src: page.photo, alt: "" })] : []));
  $("#photo-text").textContent = page.photo ? t("Cambiar foto") : t("Foto o logo");
  $("#photo-off").hidden = !page.photo;
  $("#themes").querySelectorAll("button").forEach((button) => {
    const on = button.value === page.theme;
    button.setAttribute("aria-pressed", String(on));
    if (on) $("#theme-name").textContent = button.title;
  });
  listed(page.listed);
  $("#listed-note").textContent = page.listed ? t("Google y otros la pueden mostrar") : t("Apagado, solo se llega con el código o el enlace");
  const broken = page.kind === "links" ? page.links.find((item) => !item.head && item.b.trim() && !readLink(item.b)) : undefined;
  document.querySelectorAll<HTMLElement>("#rows .line").forEach((part, at) => {
    const item = page.kind === "links" ? page.links[at] : undefined;
    part.querySelector(".wide input")?.setAttribute("aria-invalid", String(!!item && !!item.b.trim() && !readLink(item.b)));
  });
  const button = $<HTMLButtonElement>("#publish");
  const same = !!opened && JSON.stringify(toPublish(page)) === online;
  button.disabled = !page.title.trim() || same || !!broken;
  if (!button.dataset.state) {
    $("span", button).textContent = broken
      ? t("Revisa «{0}»", (broken.a || broken.b).slice(0, 24))
      : !page.title.trim() ? t("Ponle un nombre") : same ? t("Publicada") : opened ? t("Publicar cambios") : t("Publicar página");
  }
  $("#fresh").hidden = !opened;
  store.write(PAGE_DRAFT_KEY, { page, id: opened?.id ?? "", online });
}

function code() {
  const id = opened?.live?.id;
  const design = opened?.design ?? { ...DEFAULT_DESIGN, label: "none" as const };
  $("#code").replaceChildren(
    el("h2", {}, t("Su código")),
    ...(id
      ? [
          el("div", { class: "mini" }, thumbnail({ kind: "url", data: {}, design, live: opened?.live })),
          el(
            "div",
            { class: "address" },
            el("a", { href: linkOf(id), target: "_blank", rel: "noopener" }, linkOf(id).replace(/^https?:\/\//, "")),
            el("button", { type: "button", class: "quiet", onclick: () => void copy(linkOf(id), t("Enlace copiado")) }, t("Copiar")),
          ),
          el("button", { type: "button", class: "quiet", onclick: () => {
            sessionStorage.setItem(OPEN_KEY, opened!.id);
            $<HTMLAnchorElement>('.tabs [data-page="qr"]').click();
          } }, t("Diseñar y exportar el código")),
          el("p", { class: "note" }, t("Edita la página cuando quieras. El código impreso no cambia.")),
        ]
      : [el("p", { class: "note" }, t("Al publicar te damos un enlace corto y su código QR, listos para compartir o imprimir."))]),
  );
}

/* ---------- Actions ---------- */

async function usePhoto(file: File | undefined) {
  if (!file) return;
  try {
    const picture = await createImageBitmap(file);
    // Fill a square from the middle, as every app shows a profile picture.
    const side = Math.min(picture.width, picture.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 320;
    canvas.getContext("2d")!.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 320, 320);
    // Safari writes PNG when it cannot write WebP, and a PNG photo would be too heavy.
    const webp = canvas.toDataURL("image/webp", 0.85);
    let photo = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
    if (photo.length > LIMITS.photo) photo = canvas.toDataURL("image/jpeg", 0.8);
    put({ photo });
  } catch {
    toast(t("No pudimos abrir esa imagen. Prueba con PNG, JPG o WebP."));
  }
}

async function publish() {
  const sent = toPublish(page);
  const known = opened && (await library.latest(opened));
  const base: Saved = known ?? library.create({ name: sent.title.trim(), folder: "", kind: "url", data: {}, design: { ...DEFAULT_DESIGN, label: "none" } });
  // The code keeps the name of its page until someone gives it another one.
  const renamed = !known || known.name === known.live?.page?.title.trim() ? { ...base, name: sent.title.trim() } : base;
  const change = { page: sent, look: library.lookOf(renamed) };
  opened = library.fromLink(known?.live ? await changeLink(known.live.id, change) : await createLink(change), renamed);
  online = JSON.stringify(sent);
  render();
  code();
  // It is online either way; without a local copy it comes back with the key.
  await library.put(opened).catch((error) => console.error(error));
  if (!isKept()) openKey(true);
}

const kinds = bindSeg("kind", (value) => {
  put({ kind: value as PageKind });
  build();
});
const listed = bindToggle("listed", (on) => put({ listed: on }));
$("#title").addEventListener("input", (event) => put({ title: (event.target as HTMLInputElement).value }, "title"));
$("#about").addEventListener("input", (event) => put({ about: (event.target as HTMLTextAreaElement).value }, "about"));
$("#photo").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  void usePhoto(input.files?.[0]);
  input.value = "";
});
$("#photo-off").addEventListener("click", () => put({ photo: "" }));
$("#themes").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (button) put({ theme: button.value });
});
$("#fresh").addEventListener("click", () => sessionStorage.setItem(OPEN_KEY, ""));
const button = $<HTMLButtonElement>("#publish");
button.addEventListener("click", () => {
  void work(button, t("Publicada"), async () => {
    try {
      await publish();
    } catch (error) {
      toast(explain(error));
      throw error;
    }
  });
});
button.addEventListener("settled", render);

async function start() {
  const wanted = sessionStorage.getItem(OPEN_KEY);
  sessionStorage.removeItem(OPEN_KEY);
  const id = wanted ?? stored?.id;
  opened = id ? await library.get(id).catch(() => undefined) : undefined;
  if (!opened?.live?.page) opened = undefined;
  const live = opened?.live?.page;
  if (live) online = JSON.stringify(live);
  if (wanted !== null) page = live ?? emptyPage(page.kind, LANG);
  // Nobody was in the middle of a change here, so show what is online now.
  else if (live && JSON.stringify(toPublish(page)) === stored?.online) page = live;
  history.reset(page);
  await loadEngine(FONT_URL);
  build();
  render();
  code();
}
start().catch((error) => {
  console.error(error);
  toast(t("Revisa tu conexión y vuelve a abrir la página."));
});
if (ACCOUNT_PREVIEW) void import("./account");
