import { readTarget, type Rules } from "@holi/qr-live";
import { count, LANG, LOCALE, t } from "../../lib/i18n";
import { isWeb, kindOf } from "../../lib/qr/content";
import { loadEngine } from "../../lib/qr/engine";
import * as library from "../../lib/qr/library";
import type { Saved } from "../../lib/qr/library";
import { changeLink, deleteLink, explain, isKept, isRetired, linkOf, listLinks, myKey, scansOf, useKey, type Change, type LiveLink, type Scans } from "../../lib/qr/live";
import { DRAFT_KEY, FONT_URL, OPEN_KEY, PAGE_DRAFT_KEY } from "../../lib/qr/tabs";
import { saveFile } from "../../lib/files";
import { ACCOUNT_PREVIEW, LIVE } from "../../lib/site";
import { plain } from "../../lib/tools";
import { $, el, store, toast } from "../ui";
import { confirmDialog, openDialog } from "./dialog";
import { inPreview, openAccount } from "./account";
import { copy, openKey } from "./key";
import { thumbnail } from "./thumb";

let codes: Saved[] = [];
/** A folder by its name, or one of the groups below. */
let folder = "";
let picked = "";
/** Editable codes our key opens, once the server answered. */
let mine: Set<string> | null = null;
/** The key of this browser was changed from another one. */
let stale = false;
const query = $<HTMLInputElement>("#find");

const GROUPS: { id: string; name: string; has(code: Saved): boolean }[] = [
  { id: ":live", name: t("Editables"), has: (code) => !!code.live },
  { id: ":fixed", name: t("Fijos"), has: (code) => !code.live },
  { id: ":paused", name: t("En pausa"), has: (code) => code.live?.state === "paused" },
];
const inside = (code: Saved, place: string) => !place || (GROUPS.find((group) => group.id === place)?.has(code) ?? code.folder === place);

const day = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" });
const number = new Intl.NumberFormat(LOCALE);
const bare = (address: string) => address.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const content = (code: Saved) => {
  if (code.live) return code.live.page?.title ?? bare(code.live.target);
  const kind = kindOf(code.kind);
  return kind.id === "wifi" ? (code.data.ssid ?? "") : (code.data[kind.fields[0].id] ?? "");
};
const kindName = (code: Saved) =>
  code.live?.page ? { links: t("Página de enlaces"), menu: t("Menú"), card: t("Tarjeta de contacto") }[code.live.page.kind] : kindOf(code.kind).name;
/** Editable, but not with the key of this browser, or already deleted. */
const isAway = (code: Saved) => !!code.live && (mine ? !mine.has(code.live.id) : !myKey());
function tag(code: Saved) {
  const { live } = code;
  if (!live) return null;
  if (isAway(code)) return el("span", { class: "tag", "data-state": "away" }, t("Sin acceso"));
  return el("span", { class: "tag", "data-state": live.state }, { on: t("Editable"), paused: t("En pausa"), blocked: t("Bloqueado") }[live.state]);
}

function openIn(id: string, page: "qr" | "pages" = "qr") {
  sessionStorage.setItem(OPEN_KEY, id);
  $<HTMLAnchorElement>(`.tabs [data-page="${page}"]`).click();
}
document.addEventListener("click", (event) => {
  if ((event.target as Element).closest("[data-new]")) sessionStorage.setItem(OPEN_KEY, "");
});

/** Keep a change of an editable code on the server first and then here. Says whether it worked. */
async function send(code: Saved, change: Change): Promise<Saved | null> {
  try {
    const next = library.fromLink(await changeLink(code.live!.id, change), code);
    await library.put(next);
    await load();
    return next;
  } catch (error) {
    toast(explain(error));
    draw();
    return null;
  }
}

async function change(code: Saved, note = "") {
  if (code.live && !isAway(code)) {
    if (!(await send(code, { look: library.lookOf(code) }))) return;
  } else {
    await library.put({ ...code, updated: Date.now() });
    await load();
  }
  if (note) toast(note);
}

function folders() {
  const names = [...new Set(codes.map((code) => code.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, LOCALE));
  const groups = codes.some((code) => code.live) ? GROUPS.filter((group) => codes.some(group.has)) : [];
  if (folder && !names.includes(folder) && !groups.some((group) => group.id === folder)) folder = "";
  const row = (name: string, value: string) =>
    el(
      "button",
      { type: "button", class: "fil", "aria-pressed": value === folder, onclick: () => { folder = value; draw(); } },
      name,
      el("span", {}, String(codes.filter((code) => inside(code, value)).length)),
    );
  $("#folders").replaceChildren(row(t("Todos"), ""), ...groups.map((group) => row(group.name, group.id)), ...names.map((name) => row(name, name)));
  return names;
}

/* ---------- One code ---------- */

const region = new Intl.DisplayNames([LANG], { type: "region" });
const place = (code: string) => {
  try {
    return /^[A-Z]{2}$/.test(code) && code !== "XX" ? (region.of(code) ?? code) : t("Sin datos");
  } catch {
    return t("Sin datos");
  }
};
const DEVICES: Record<string, string> = { ios: "iPhone", android: "Android", other: t("Computadora u otro") };
const seen = new Map<string, Scans>();

/** The last 14 days, today at the right. The server counts in days of whoever made the code. */
function chart({ days, countries, devices }: Scans, total: number) {
  const found = new Map(days.map((item) => [item.name, item.n]));
  const local = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const last = Array.from({ length: 14 }, (_, at) => {
    const date = new Date();
    date.setDate(date.getDate() - 13 + at);
    return { date, n: found.get(local(date)) ?? 0 };
  });
  const top = Math.max(1, ...last.map((item) => item.n));
  const sum = last.reduce((all, item) => all + item.n, 0);
  const short = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" });
  const fact = (n: number, name: string) => el("div", {}, el("b", {}, number.format(n)), el("span", {}, name));
  const split = (list: Scans["days"], name: (id: string) => string) =>
    list.slice(0, 5).map((item) => el("p", { class: "split" }, name(item.name), el("b", {}, number.format(item.n))));
  return [
    el("div", { class: "facts" }, fact(last[13].n, t("Hoy")), fact(sum, t("14 días")), fact(total, t("En total"))),
    ...(total
      ? [
          el(
            "div",
            { class: "bars", role: "img", "aria-label": t("{0} visitas en 14 días", sum) },
            ...last.map((item) => {
              const bar = el("i", { title: `${short.format(item.date)}: ${number.format(item.n)}` });
              bar.style.height = `${(item.n / top) * 100}%`;
              return bar;
            }),
          ),
          el("div", { class: "ends" }, el("span", {}, short.format(last[0].date)), el("span", {}, t("Hoy"))),
          el("details", {}, el("summary", {}, t("Países y equipos")), ...split(countries, place), el("hr"), ...split(devices, (id) => DEVICES[id] ?? id)),
        ]
      : [el("p", { class: "note" }, t("Todavía nadie lo ha abierto."))]),
  ];
}

function destination(code: Saved) {
  const live = code.live!;
  if (live.page) {
    return el(
      "div",
      { class: "sec" },
      el("h2", {}, t("Página")),
      el("p", { class: "note found" }, live.page.title),
      el("button", { type: "button", class: "quiet", onclick: () => openIn(code.id, "pages") }, t("Editar la página")),
    );
  }
  const input = el("input", { value: live.target, maxLength: 2048, inputMode: "url", autocomplete: "off", oninput: () => { button.disabled = input.value.trim() === live.target; } });
  const go = async (target: string) => {
    // What was typed in another kind, like a WhatsApp number, no longer describes where it goes.
    const next = { ...code, kind: "url", data: { url: target } };
    return send(code, { target, look: library.lookOf(next) });
  };
  const button = el("button", { type: "submit", class: "quiet", disabled: true }, t("Cambiar destino"));
  return el(
    "form",
    {
      class: "sec",
      onsubmit: async (event: Event) => {
        event.preventDefault();
        const typed = input.value.trim();
        const target = readTarget(/^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`);
        if (!target) return toast(t("Escribe una dirección web completa, como https://ejemplo.com"));
        button.disabled = true;
        const next = await go(target);
        if (next) {
          toast(t("Destino cambiado"), {
            name: t("Deshacer"),
            run: () => void send(next, { target: live.target, look: library.lookOf(code) }),
          });
        }
      },
    },
    el("label", { class: "field" }, t("Destino"), input),
    button,
  );
}

function rulesOf(code: Saved) {
  const live = code.live!;
  const set = async (change: Rules) => {
    const rules = Object.fromEntries(Object.entries({ ...live.rules, ...change }).filter(([, value]) => value));
    if (await send(code, { rules })) toast(t("Regla guardada"));
  };
  const field = (key: keyof Rules, label: string, type: string) => {
    const input = el("input", {
      type,
      value: live.rules[key] ?? "",
      placeholder: type === "date" ? "" : "https://…",
      autocomplete: "off",
      onchange: () => {
        const typed = input.value.trim();
        void set({ [key]: type === "date" || !typed || /^https?:/i.test(typed) ? typed : `https://${typed}` });
      },
    });
    return el("label", { class: "field" }, label, input);
  };
  const flip = el("button", {
    type: "button",
    class: "toggle",
    role: "switch",
    "aria-checked": String(live.state === "on"),
    "aria-label": t("Activo"),
    onclick: async () => {
      const state = live.state === "on" ? "paused" : "on";
      if (await send(code, { state })) toast(state === "on" ? t("El código vuelve a funcionar") : t("En pausa: quien lo abra verá un aviso"));
    },
  });
  return el(
    "div",
    { class: "sec" },
    el("div", { class: "toggle-row" }, t("Activo"), flip),
    el(
      "details",
      { open: Object.keys(live.rules).length > 0 },
      el("summary", {}, t("Reglas")),
      field("until", t("Último día que funciona"), "date"),
      ...(live.page ? [] : [field("ios", t("En iPhone y iPad abrir"), "text"), field("android", t("En Android abrir"), "text")]),
    ),
  );
}

let shownDetail = "";
function detail(names: string[]) {
  const box = $("#detail");
  const code = codes.find((item) => item.id === picked);
  box.hidden = !code;
  $("#shell").style.gridTemplateColumns = code ? "" : "236px minmax(0, 1fr)";
  if (code) $("#shell").style.gridTemplateColumns = innerWidth > 1100 ? "236px minmax(0, 1fr) 340px" : "";
  if (!code) {
    shownDetail = "";
    return;
  }
  // Drawing again after a search or a sync must not wipe what someone is typing here.
  const state = JSON.stringify([code, isAway(code), names]);
  if (state === shownDetail) return;
  shownDetail = state;
  const { live } = code;
  const away = isAway(code);
  const name = el("input", {
    value: code.name,
    maxLength: 80,
    autocomplete: "off",
    onchange: () => void change({ ...code, name: name.value.trim() || code.name }, t("Nombre cambiado")),
  });
  const box2 = el("input", {
    value: code.folder,
    maxLength: 40,
    placeholder: t("Sin carpeta"),
    autocomplete: "off",
    onchange: () => void change({ ...code, folder: box2.value.trim() }, box2.value.trim() ? t("Movido a {0}", box2.value.trim()) : t("Fuera de carpetas")),
  });
  box2.setAttribute("list", "names");
  const naming = el(
    "div",
    { class: "sec" },
    el("label", { class: "field" }, t("Nombre"), name),
    el("label", { class: "field" }, t("Carpeta"), box2),
    el("datalist", { id: "names" }, ...names.map((item) => el("option", { value: item }))),
  );
  const parts: (Node | null)[] = [el("div", { class: "big" }, thumbnail(code))];
  if (live) {
    parts.push(
      el(
        "div",
        { class: "sec" },
        el(
          "div",
          { class: "address" },
          el("a", { href: linkOf(live.id), target: "_blank", rel: "noopener" }, linkOf(live.id).replace(/^https?:\/\//, "")),
          el("button", { type: "button", class: "quiet", onclick: () => void copy(linkOf(live.id), t("Enlace copiado")) }, t("Copiar")),
        ),
        away ? el("p", { class: "note" }, t("Este código se eliminó o es de otra clave. Si tienes esa clave, ábrela para editarlo.")) : null,
        live.state === "blocked" ? el("p", { class: "note" }, t("Bloqueamos este código porque llevaba a un sitio peligroso.")) : null,
      ),
    );
    if (!away && live.state !== "blocked") {
      const visits = el("div", { class: "sec" }, el("h2", {}, t("Visitas")));
      const before = seen.get(live.id);
      if (before) visits.append(...chart(before, live.total));
      scansOf(live.id).then(
        (scans) => {
          seen.set(live.id, scans);
          live.total = Math.max(live.total, scans.days.reduce((all, item) => all + item.n, 0));
          visits.replaceChildren(el("h2", {}, t("Visitas")), ...chart(scans, live.total));
          const row = document.querySelector('#rows [aria-pressed="true"] > :last-child');
          if (row && picked === code.id) row.textContent = count(live.total, "{0} visita", "{0} visitas");
        },
        () => before ?? visits.append(el("p", { class: "note" }, t("No pudimos traer las visitas."))),
      );
      parts.push(destination(code), visits, rulesOf(code));
    }
    parts.push(naming);
  } else {
    parts.push(
      naming,
      el(
        "div",
        { class: "sec" },
        el("h2", {}, kindOf(code.kind).name),
        el("p", { class: "note found" }, content(code)),
        el("p", { class: "note" }, t("Guardado el {0}", day.format(code.created))),
        LIVE && isWeb(kindOf(code.kind)) ? el("p", { class: "note" }, t("Es fijo: no se puede cambiar después de imprimirlo ni saber cuánto se usa.")) : null,
      ),
    );
  }
  parts.push(
    el(
      "div",
      { class: "sec foot" },
      el(
        "div",
        { class: "two" },
        live ? null : el("button", { type: "button", class: "quiet", onclick: () => void duplicate(code) }, t("Duplicar")),
        el("button", { type: "button", class: "quiet danger", onclick: () => void erase(code) }, away ? t("Quitar de la lista") : t("Eliminar")),
        live && !away && live.state !== "blocked" ? el("button", { type: "button", class: "quiet", onclick: () => openIn(code.id) }, t("Editar diseño")) : null,
      ),
      live
        ? null
        : el("button", { type: "button", class: "go press", onclick: () => openIn(code.id) }, el("b"), el("span", {}, t("Editar y exportar"))),
    ),
  );
  box.replaceChildren(...parts.filter((part) => part !== null));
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
  const online = !!code.live && !isAway(code);
  if (online) {
    const sure = await confirmDialog(
      t("¿Eliminar «{0}» para siempre?", code.name),
      t("Quien escanee el código impreso verá un aviso de que ya no existe. No se puede deshacer. Si solo quieres detenerlo, ponlo en pausa."),
      t("Eliminar"),
    );
    if (!sure) return;
    try {
      await deleteLink(code.live!.id);
    } catch (error) {
      return toast(explain(error));
    }
    mine?.delete(code.live!.id);
  }
  await library.remove(code.id);
  picked = "";
  await load();
  toast(t("Se eliminó «{0}»", code.name), online ? undefined : { name: t("Deshacer"), run: () => void library.put(code).then(load) });
}

/* ---------- The list ---------- */

function draw() {
  const names = folders();
  const words = plain(query.value);
  const shown = codes.filter((code) => inside(code, folder) && plain(`${code.name} ${content(code)} ${kindName(code)} ${code.live?.id ?? ""}`).includes(words));
  $("#heading").textContent = GROUPS.find((group) => group.id === folder)?.name ?? (folder || t("Mis códigos"));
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
        el("span", {}, el("b", {}, code.name), el("span", {}, kindName(code), code.live ? " " : "", tag(code))),
        el("span", { class: "o" }, el("span", {}, content(code))),
        el("span", { class: "o" }, code.live ? count(code.live.total, "{0} visita", "{0} visitas") : day.format(code.updated)),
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
  keybox();
}

async function load() {
  codes = await library.list();
  draw();
}

addEventListener("holi:account", keybox);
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
  // Keep whichever copy was edited last, and one row per editable code.
  const same = (a: Saved, b: Saved) => a.id === b.id || (!!a.live && a.live.id === b.live?.id);
  const newer = found.flatMap((code) => {
    const known = codes.find((item) => same(item, code));
    return known && known.updated >= code.updated ? [] : [{ ...code, id: known?.id ?? code.id }];
  });
  await library.put(...newer);
  await load();
  toast(newer.length ? count(newer.length, "{0} código agregado", "{0} códigos agregados") : t("Ya tenías todos esos códigos"));
  if (newer.some((code) => code.live)) void sync();
});

/* ---------- The key and the server ---------- */

function keybox() {
  const box = document.querySelector<HTMLElement>("#keybox");
  if (!box) return;
  const key = myKey();
  const warn = !!key && !isKept() && codes.some((code) => code.live);
  // In test versions the account takes the place of the key, which is still what works.
  if (ACCOUNT_PREVIEW && !warn) {
    box.replaceChildren(
      el("b", {}, inPreview() ? t("Tu cuenta") : t("Códigos editables")),
      el("p", {}, inPreview() ? t("Ejemplo sin conectar. Lo que guardas funciona con tu clave.") : t("Con tu cuenta los abrirás en cualquier equipo.")),
      el("button", { type: "button", class: "quiet", onclick: openAccount }, inPreview() ? t("Ver mi cuenta") : t("Entrar")),
      key ? el("button", { type: "button", class: "link", onclick: () => openKey(false, () => void keyChanged()) }, t("Ver mi clave")) : "",
      key && !stale && !codes.some(isAway) ? "" : el("button", { type: "button", class: "link", onclick: () => askKey() }, t("Abrir con una clave")),
    );
    return;
  }
  box.dataset.warn = String(warn);
  box.replaceChildren(
    el("b", {}, warn ? t("Guarda tu clave") : key ? t("Tu clave") : t("Códigos editables")),
    el("p", {}, warn ? t("Si se borra este navegador, sin ella no podrás editar tus códigos.") : key ? t("Con ella abres tus códigos editables en otro equipo.") : t("¿Los hiciste en otro equipo? Ábrelos aquí con tu clave.")),
    key
      ? el("button", { type: "button", class: "quiet", onclick: () => openKey(warn, () => void keyChanged()) }, warn ? t("Guardarla ahora") : t("Ver mi clave"))
      : "",
    key && !stale && !codes.some(isAway) ? "" : el("button", { type: "button", class: "quiet", onclick: () => askKey() }, t("Abrir con una clave")),
  );
}
/** After changing the key, saying it is kept, or taking it away from this browser. */
async function keyChanged() {
  if (!myKey()) {
    // Whoever takes the key away does not want these codes left on this device.
    for (const code of codes) if (code.live && (!mine || mine.has(code.live.id))) await library.remove(code.id);
    mine = null;
    stale = false;
    picked = "";
    localStorage.removeItem(PAGE_DRAFT_KEY);
    if (store.read<{ live?: boolean }>(DRAFT_KEY)?.live) localStorage.removeItem(DRAFT_KEY);
  }
  await load();
}

async function take(links: LiveLink[]) {
  stale = false;
  mine = new Set(links.map((link) => link.id));
  const news = links.flatMap((link) => {
    const known = codes.find((code) => code.live?.id === link.id);
    const next = library.fromLink(link, known);
    return known && JSON.stringify(known) === JSON.stringify(next) ? [] : [next];
  });
  if (news.length) await library.put(...news);
  await load();
}
async function sync() {
  if (!LIVE || !myKey()) return;
  const note = $("#sync");
  try {
    await take(await listLinks());
    note.hidden = true;
  } catch (error) {
    if (isRetired(error)) {
      // Nothing here can be changed until the new key is opened.
      mine = new Set();
      stale = true;
      draw();
    }
    note.textContent = codes.some((code) => code.live) || isRetired(error) ? t("Ves lo último que guardamos aquí. {0}", explain(error)) : "";
    note.hidden = !note.textContent;
  }
}

function askKey(text = "") {
  const input = el("input", { value: text, autocomplete: "off", spellcheck: false, placeholder: "HOLI-…" });
  const joins = !!myKey() && codes.some((code) => code.live && !isAway(code));
  const box = openDialog(
    t("Abrir con una clave"),
    el("p", {}, joins ? t("Verás aquí los códigos de esa clave. Los que hiciste en este navegador se juntan con ellos y desde ahora usarán esa clave.") : t("Verás aquí los códigos y páginas de esa clave y podrás editarlos.")),
    el(
      "form",
      {
        onsubmit: async (event: Event) => {
          event.preventDefault();
          try {
            const links = await useKey(input.value);
            box.close();
            await take(links);
            toast(count(links.length, "{0} código listo para editar", "{0} códigos listos para editar"));
          } catch (error) {
            toast(explain(error));
          }
        },
        class: "stack",
      },
      el("label", { class: "field" }, t("Clave"), input),
      el(
        "div",
        { class: "two" },
        el("button", { type: "button", class: "quiet", onclick: () => box.close() }, t("Cancelar")),
        el("button", { type: "submit", class: "quiet" }, t("Abrir")),
      ),
    ),
  );
}

/** A key that came from another device goes after the #. Take it off the address at once. */
function arrival(): string {
  const key = LIVE ? new URLSearchParams(location.hash.slice(1)).get("key") ?? "" : "";
  if (key) history.replaceState(null, "", location.pathname);
  return key;
}

async function start() {
  const key = arrival();
  await loadEngine(FONT_URL);
  await load();
  if (key && key !== myKey()) askKey(key);
  await sync();
}
start().catch((error) => {
  console.error(error);
  $("#rows").replaceChildren(
    el("div", { class: "void" }, el("b", {}, t("No pudimos abrir tus códigos")), el("span", {}, t("Este navegador bloquea el guardado, por ejemplo en una ventana privada."))),
  );
});
