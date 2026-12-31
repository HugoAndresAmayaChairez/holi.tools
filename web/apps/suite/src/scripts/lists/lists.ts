import { count, HERE, LANG, LOCALE, t, type Text } from "../../lib/i18n";
import { saveFile } from "../../lib/files";
import { COUNTRIES, writePhone, type Fixes } from "../../lib/lists/fix";
import { KINDS, titleKey, type Kind } from "../../lib/lists/kind";
import type { Info, Out, Shown, Summary, View } from "../../lib/lists/lists.worker";
import { FRESH, type Recipe } from "../../lib/lists/plan";
import { takeFiles } from "../files";
import { $, bindSeg, bindToggle, el, History, line, store, toast, typing, work } from "../ui";
import { kindIcon, refresh, rowsText, setup } from "./table";
import { ask, broken } from "./worker";

const KEY = "holi.lists";
const app = $("#app");
const page = app.dataset.page;
const number = new Intl.NumberFormat(LOCALE);
const amount = (value: number) => number.format(value);

/** A sheet that is open. It can wait without being used. */
interface Sheet extends Info {
  on: boolean;
}
interface State {
  sheets: Sheet[];
  recipe: Recipe;
}
interface Prefs {
  fixes: Fixes;
  out: Out;
  aside: boolean;
}

/* ---------- what is remembered ---------- */
const HOME: Record<string, string> = { MX: "MX", US: "US", CA: "US", ES: "ES", CO: "CO", CL: "CL", PE: "PE", GT: "GT", CR: "CR", EC: "EC", BR: "BR", PT: "PT", FR: "FR", DE: "DE", AT: "DE", IT: "IT" };
function remembered(): Prefs {
  const saved = (store.read<Partial<Prefs>>(KEY) ?? {}) as Partial<Prefs>;
  // An English browser says little about the phones of someone who reads this page in Spanish.
  const own = navigator.languages.find((tag) => tag.startsWith(`${LANG}-`) && HOME[tag.split("-")[1].toUpperCase()]);
  const region = own ? HOME[own.split("-")[1].toUpperCase()] : HERE.country;
  const base: Fixes = { ...FRESH.fixes, country: region, dates: region === "US" ? "mdy" : "dmy" };
  const from = (saved.fixes ?? {}) as Partial<Fixes>;
  const pick = <K extends keyof Fixes>(key: K, all: readonly Fixes[K][]) => {
    if (all.includes(from[key] as Fixes[K])) base[key] = from[key] as Fixes[K];
  };
  pick("names", ["title", "upper", "keep"]);
  pick("phones", ["spaced", "plain", "world", "keep"]);
  pick("dates", ["dmy", "ymd", "mdy", "keep"]);
  pick("country", Object.keys(COUNTRIES));
  for (const key of ["spaces", "emails", "numbers", "codes"] as const) pick(key, [true, false]);
  return { fixes: base, out: page === "listContacts" ? "vcf" : saved.out === "csv" ? "csv" : "xlsx", aside: saved.aside !== false };
}
const prefs = remembered();
const keep = () => store.write(KEY, { ...prefs, out: prefs.out === "vcf" ? "xlsx" : prefs.out });

const blank = (): State => ({ sheets: [], recipe: { ...FRESH, way: page === "listCompare" ? "match" : "stack", match: { ...FRESH.match, keep: "all" }, fixes: prefs.fixes } });
let state = blank();
let summary: Summary | null = null;
let view: View = "all";
let find = "";
/** Something was decided by hand and has not been saved. */
let unsaved = false;
const history = new History<State>(state, (value) => {
  state = value;
  prefs.fixes = value.recipe.fixes;
  drawChoices();
  void update();
});

function change(next: Partial<Recipe>, key = ""): void {
  state = { ...state, recipe: { ...state.recipe, ...next } };
  history.put(state, key);
  unsaved = true;
  void update();
}
const setFixes = (next: Partial<Fixes>) => {
  prefs.fixes = { ...state.recipe.fixes, ...next };
  keep();
  change({ fixes: prefs.fixes });
};
const setDupes = (next: Partial<Recipe["dupes"]>) => change({ dupes: { ...state.recipe.dupes, ...next } });
const used = () => state.sheets.filter(({ on }) => on);

/* ---------- running ---------- */
let running = false;
let again = false;
let top = false;
/** Only the last request matters: what changed meanwhile goes in one more round. */
async function update(): Promise<void> {
  drawSources();
  if (running) {
    again = true;
    return;
  }
  running = true;
  app.classList.add("thinking");
  try {
    do {
      again = false;
      const sources = used().map(({ id, header }) => ({ id, header }));
      if (!sources.length) {
        summary = null;
        draw();
        continue;
      }
      if (matching() && !state.recipe.match.left) {
        const guess = await ask({ kind: "guess", recipe: { ...state.recipe, sources } });
        state.recipe = { ...state.recipe, match: { ...state.recipe.match, ...guess } };
      }
      const found = await ask({ kind: "run", recipe: { ...state.recipe, sources } });
      if (again) continue;
      summary = found;
      if (view !== "all" && !summary.counts[view]) view = "all";
      draw();
      await refresh({ columns: summary.columns, view, find, sort: state.recipe.sort, top });
      top = false;
    } while (again);
  } catch (error) {
    if ((error as Error).message !== "stopped") toast(t("No se pudo, intenta de nuevo"));
    console.error(error);
  } finally {
    running = false;
    app.classList.remove("thinking");
  }
}
const matching = () => state.recipe.way === "match" && used().length > 1;

/* ---------- files ---------- */
const TROUBLE: Record<string, Text> = {
  locked: "tiene contraseña. Quítasela en Excel y vuelve a abrirlo.",
  xlsb: "es un libro binario (XLSB). Guárdalo en Excel como XLSX.",
  ancient: "es de una versión de Excel anterior a 1997. Guárdalo como XLSX.",
  big: "es demasiado grande para abrirlo aquí.",
  empty: "no tiene datos.",
  unknown: "no es una lista de Excel ni un CSV.",
};
function take({ added, failed }: { added: Info[]; failed: { name: string; why: string }[] }): void {
  if (failed.length) toast(`${failed[0].name}: ${t(TROUBLE[failed[0].why] ?? "no se pudo leer.")}`);
  if (!added.length) return;
  const visible = added.filter(({ hidden }) => !hidden);
  // Sheets with the same titles, such as one per month, go together. The rest wait until someone asks for them.
  const first = new Map<string, string>();
  const sheets = added.map((info) => {
    const usable = !info.hidden || !visible.length;
    if (usable && !first.has(info.file)) first.set(info.file, info.titles);
    return { ...info, on: usable && first.get(info.file) === info.titles };
  });
  const fresh = !state.sheets.length;
  state = { ...state, sheets: [...state.sheets, ...sheets] };
  if (fresh) {
    history.reset(state);
    top = true;
  } else history.put(state);
  const waiting = sheets.filter(({ on }) => !on).length;
  if (waiting && !failed.length) toast(count(waiting, "Hay {0} hoja más. Actívala a la izquierda si la necesitas.", "Hay {0} hojas más. Actívalas a la izquierda si las necesitas."));
  void update();
}
async function add(files: File[]): Promise<void> {
  app.classList.add("busy");
  const title = $("#invite").textContent;
  $("#invite").textContent = t("Abriendo…");
  try {
    take(await ask({ kind: "open", files: files.map((file) => ({ name: file.name, blob: file })) }));
  } catch (error) {
    console.error(error);
    toast(t("No se pudo, intenta de nuevo"));
  } finally {
    app.classList.remove("busy");
    $("#invite").textContent = title;
  }
}
// Before the one that takes files: Excel also copies a picture of the cells.
addEventListener("paste", (event) => {
  if (typing(event.target)) return;
  const text = event.clipboardData?.getData("text/plain") ?? "";
  if (!/[\t\n]/.test(text.trim())) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const copies = state.sheets.filter(({ file }) => file.startsWith(t("Celdas pegadas"))).length;
  void ask({ kind: "paste", text, name: copies ? `${t("Celdas pegadas")} ${copies + 1}` : t("Celdas pegadas") }).then(take, console.error);
}, true);
takeFiles((files) => void add(files));
$("#example").addEventListener("click", async () => {
  const { SAMPLE } = await import("../../lib/lists/sample");
  await add(SAMPLE.map(({ name, text }) => new File([text], name, { type: "text/csv" })));
  if (page !== "listClean" && page !== "listMerge") return;
  setDupes({ by: [titleKey(t("Teléfono"))], alike: true });
  drawChoices();
});
broken.tell = () => {
  state = blank();
  history.reset(state);
  summary = null;
  drawSources();
  draw();
  toast(t("Tu equipo se quedó sin memoria. Abre los archivos otra vez, o menos a la vez."));
};

function setSheet(id: number, next: Partial<Sheet>): void {
  const clears = "header" in next || "on" in next;
  state = {
    sheets: state.sheets.map((sheet) => (sheet.id === id ? { ...sheet, ...next } : sheet)),
    recipe: clears ? { ...state.recipe, match: { ...state.recipe.match, left: "", right: "" } } : state.recipe,
  };
  history.put(state);
  void update();
}
function drawSources(): void {
  const { sheets } = state;
  $("#lists-box").hidden = !sheets.length;
  $("#how").hidden = !!sheets.length;
  $("#way-box").hidden = used().length < 2;
  const many = (file: string) => sheets.filter((sheet) => sheet.file === file).length > 1;
  $("#sources").replaceChildren(
    ...sheets.map((sheet) => {
      const { id, file, sheet: name, rows, header, on } = sheet;
      const title = many(file) && name ? name : file;
      const toggle = el("button", { type: "button", class: "toggle", role: "switch", "aria-checked": String(on), "aria-label": t("Usar {0}", title), onclick: () => setSheet(id, { on: !on }) });
      const titles = el("select", { "aria-label": t("Dónde están los títulos de {0}", title), onchange: () => setSheet(id, { header: Number(titles.value) }) },
        el("option", { value: "-1" }, t("Sin títulos")),
        ...Array.from({ length: Math.max(15, header + 1) }, (_, at) => el("option", { value: String(at) }, t("Títulos en el renglón {0}", at + 1))));
      titles.value = String(header);
      return el("div", { class: `source${on ? " on" : ""}` },
        el("div", {}, el("b", { title: file }, title), el("small", {}, many(file) && name ? `${file} · ${rowsText(rows)}` : rowsText(rows))),
        toggle,
        el("button", { type: "button", class: "icon", title: t("Quitar"), "aria-label": t("Quitar {0}", title), onclick: () => drop(id) }, line("M7 7l10 10M17 7 7 17", 18)),
        on && titles);
    }),
  );
}
function drop(id: number): void {
  state = { sheets: state.sheets.filter((sheet) => sheet.id !== id), recipe: { ...state.recipe, match: { ...state.recipe.match, left: "", right: "" } } };
  if (state.sheets.length) history.put(state);
  else {
    // Nothing is left to go back to, so the memory can be freed.
    void ask({ kind: "close", ids: history.all().flatMap(({ sheets }) => sheets.map((sheet) => sheet.id)) });
    state = blank();
    history.reset(state);
    unsaved = false;
  }
  void update();
}

/* ---------- joining ---------- */
const way = bindSeg("way", (value) => change({ way: value as Recipe["way"] }));
const [left, right] = [$<HTMLSelectElement>("#left"), $<HTMLSelectElement>("#right")];
left.addEventListener("change", () => change({ match: { ...state.recipe.match, left: left.value } }));
right.addEventListener("change", () => change({ match: { ...state.recipe.match, right: right.value } }));
$("#swap").addEventListener("click", () => {
  const on = used();
  const [a, b] = on;
  state = {
    sheets: state.sheets.map((sheet) => (sheet === a ? b : sheet === b ? a : sheet)),
    recipe: { ...state.recipe, match: { ...state.recipe.match, left: state.recipe.match.right, right: state.recipe.match.left } },
  };
  history.put(state);
  void update();
});
const picks = $("#keep-rows");
function drawMatch(): void {
  const on = used();
  const match = matching();
  $("#stack-box").hidden = match;
  $("#match-box").hidden = !match;
  if (!match || !summary?.sides) return;
  const [a, b] = on.map(({ file, sheet }) => (on.filter((one) => one.file === file).length > 1 ? sheet : file));
  $("#match-note").textContent = on.length > 2 ? t("Se cruzan las dos primeras listas. Apaga las demás o cambia cuáles usas.") : t("Busca cada renglón de la primera lista en la segunda y le agrega sus datos.");
  $("#left-name").textContent = t("Columna de {0}", a);
  $("#right-name").textContent = t("Es la misma que en {0}", b);
  [left, right].forEach((select, side) => {
    select.replaceChildren(...summary!.sides![side].map(({ id, name }) => el("option", { value: id }, name)));
    select.value = side ? state.recipe.match.right : state.recipe.match.left;
  });
  const options: [Recipe["match"]["keep"], string][] = [["all", t("Todos los de {0}", a)], ["both", t("Solo los que están en ambas")], ["missing", t("Solo los que faltan en {0}", b)]];
  picks.replaceChildren(
    ...options.map(([value, name]) => el("button", { type: "button", role: "radio", "aria-checked": String(state.recipe.match.keep === value), onclick: () => change({ match: { ...state.recipe.match, keep: value } }) }, el("i"), name)),
    summary.twice ? el("p", { class: "note hot" }, count(summary.twice, "{0} dato se repite en la segunda lista. Usamos el primero.", "{0} datos se repiten en la segunda lista. Usamos el primero de cada uno.")) : "",
  );
}

/* ---------- cleaning ---------- */
const names = bindSeg("names", (value) => setFixes({ names: value as Fixes["names"] }));
const country = $<HTMLSelectElement>("#country");
const phones = $<HTMLSelectElement>("#phones");
const dates = $<HTMLSelectElement>("#dates");
country.addEventListener("change", () => {
  setFixes({ country: country.value });
  drawPhones();
});
phones.addEventListener("change", () => setFixes({ phones: phones.value as Fixes["phones"] }));
dates.addEventListener("change", () => setFixes({ dates: dates.value as Fixes["dates"] }));
const toggles = (["emails", "numbers", "codes", "spaces"] as const).map((id) => [id, bindToggle(id, (on) => setFixes({ [id]: on }))] as const);
function drawPhones(): void {
  const { country: place, phones: chosen } = state.recipe.fixes;
  const digits = ({ MX: "3312345678", BR: "11912345678", PT: "912345678", FR: "612345678", DE: "3012345678", IT: "3123456789" } as Record<string, string>)[place] ?? "4155550132899".slice(0, COUNTRIES[place].length[0]);
  const example = (style: Fixes["phones"]) => writePhone({ digits, abroad: "", extension: "" }, place, style);
  phones.replaceChildren(...(["spaced", "world", "plain"] as const).map((style) => el("option", { value: style }, example(style))), el("option", { value: "keep" }, t("Igual")));
  phones.value = chosen;
}
const dupes = bindToggle("dupes", (on) => setDupes({ on }));
const keepSeg = bindSeg("keep", (value) => setDupes({ keep: value as Recipe["dupes"]["keep"] }));
const alike = bindToggle("alike", (on) => setDupes({ alike: on }));
const origin = bindToggle("origin", (on) => change({ origin: on }));
const aside = bindToggle("aside", (on) => {
  prefs.aside = on;
  keep();
  draw();
});
const out = bindSeg("out", (value) => {
  prefs.out = value as Out;
  keep();
  draw();
});
/** Controls that follow the recipe, after opening, undoing or redoing. */
function drawChoices(): void {
  const { recipe } = state;
  way.set(recipe.way);
  names.set(recipe.fixes.names);
  country.value = recipe.fixes.country;
  dates.value = recipe.fixes.dates;
  toggles.forEach(([id, set]) => set(recipe.fixes[id]));
  dupes(recipe.dupes.on);
  keepSeg.set(recipe.dupes.keep);
  alike(recipe.dupes.alike);
  origin(recipe.origin);
  aside(prefs.aside);
  out.set(prefs.out);
  drawPhones();
}
function drawClean(): void {
  const kinds = new Set(summary?.columns.map(({ kind }) => kind));
  document.querySelectorAll<HTMLElement>(".fix").forEach((box) => {
    const mine = box.dataset.kind!.split(" ") as Kind[];
    box.hidden = !!summary && !mine.includes("text") && !mine.some((kind) => kinds.has(kind));
  });
  document.querySelectorAll<HTMLElement>("[data-tally]").forEach((box) => {
    const which = box.dataset.tally as Kind;
    const mine = [summary?.tally[which], which === "code" ? summary?.tally.zip : undefined];
    const fixed = mine.reduce((sum, one) => sum + (one?.fixed ?? 0), 0);
    const doubt = mine.reduce((sum, one) => sum + (one?.doubt ?? 0), 0);
    box.replaceChildren(fixed ? (fixed === 1 ? t("{0} cambio", 1) : t("{0} cambios", amount(fixed))) : "", fixed && doubt ? " · " : "", doubt ? el("em", {}, t("{0} por revisar", amount(doubt))) : "");
  });
}
function drawDupes(): void {
  const { dupes: now } = state.recipe;
  $("#dupes-box").hidden = !now.on;
  if (!summary) return;
  const chip = (name: string, on: boolean, extra: number, click: () => void) => el("button", { type: "button", class: "chip", "aria-pressed": String(on), onclick: click }, name, extra > 0 && el("small", {}, amount(extra)));
  $("#by").replaceChildren(
    chip(t("Todo el renglón"), !now.by.length, 0, () => setDupes({ by: [] })),
    ...summary.columns.filter(({ id }) => !id.startsWith("·origin")).map(({ id, name, chance }) => chip(name, now.by.includes(id), chance, () => setDupes({ by: now.by.includes(id) ? now.by.filter((one) => one !== id) : [...now.by, id] }))),
  );
  const chosen = summary.columns.filter(({ id }) => now.by.includes(id)).map(({ name }) => name);
  $("#by-note").textContent =
    chosen.length > 1
      ? t("Deben coincidir {0} a la vez.", new Intl.ListFormat(LOCALE).format(chosen))
      : chosen.length
        ? t("No importan mayúsculas, acentos ni espacios. Los vacíos no cuentan.")
        : t("El número dice cuántos se repiten en cada columna.");
  $("#alike-row").hidden = !summary.columns.some(({ kind }) => kind === "name");
}

/* ---------- names that look alike ---------- */
let later = 0;
function drawAsk(): void {
  const box = $("#ask");
  const pairs = summary?.pairs ?? [];
  if (later >= pairs.length) later = 0;
  const pair = pairs[later];
  box.hidden = !pair || !state.recipe.dupes.on || !state.recipe.dupes.alike;
  if (!pair || !summary) return;
  const decide = (list: "same" | "different") => change({ [list]: [...state.recipe[list], pair.key] });
  // Only what helps to decide: columns where at least one has something.
  const useful = summary.columns.flatMap((_, at) => (pair.rows.some(({ cells }) => cells[at]) ? [at] : [])).slice(0, 6);
  box.replaceChildren(
    el("div", { class: "ask-head" }, el("b", {}, t("¿Son la misma persona?")), el("small", {}, t("{0} de {1}", later + 1, amount(pairs.length)))),
    el("div", { class: "both" },
      ...pair.rows.map((side) => el("dl", {},
        ...useful.flatMap((at) => [el("dt", {}, summary!.columns[at].name), el("dd", { class: pair.equal[at] || !side.cells[at] ? "" : "other" }, side.cells[at] || "–")]),
        el("dd", { class: "place" }, t("{0}, renglón {1}", side.file, amount(side.line)))))),
    el("div", { class: "answers" },
      el("button", { type: "button", class: "quiet yes", onclick: () => decide("same") }, t("Sí, juntarlas")),
      el("button", { type: "button", class: "quiet", onclick: () => decide("different") }, t("No")),
      pairs.length > 1 && el("button", { type: "button", class: "link", onclick: () => { later++; drawAsk(); } }, t("Después"))),
  );
}

/* ---------- the table ---------- */
const VIEWS: [View, Text][] = [["all", "Todo"], ["fixed", "Arreglados"], ["doubt", "Por revisar"], ["repeats", "Repetidos"]];
let finding = 0;
$<HTMLInputElement>("#find").addEventListener("input", (event) => {
  clearTimeout(finding);
  finding = window.setTimeout(() => {
    find = (event.target as HTMLInputElement).value.trim();
    reload();
  }, 160);
});
const reload = () => summary && void refresh({ columns: summary.columns, view, find, sort: state.recipe.sort, top: true }).catch(console.error);
function drawViews(): void {
  $("#views").replaceChildren(
    ...VIEWS.map(([id, name]) => {
      const total = summary!.counts[id];
      return el("button", { type: "button", class: `view ${id}`, "aria-pressed": String(view === id), disabled: !total && id !== "all", onclick: () => {
        view = id;
        drawViews();
        reload();
      } }, t(name), el("small", {}, amount(total)));
    }),
  );
}
const without = <T,>(all: Record<string, T>, key: string) => Object.fromEntries(Object.entries(all).filter(([one]) => one !== key));
setup(
  {
    edit: (row, column, text) => change({ edits: { ...state.recipe.edits, [`${row}|${column}`]: text } }),
    restore: (row, column, text) => {
      const key = `${row}|${column}`;
      // Written by hand goes back to the automatic fix; a fix goes back to what the file said.
      if (key in state.recipe.edits) change({ edits: without(state.recipe.edits, key) });
      else change({ edits: { ...state.recipe.edits, [key]: text } });
    },
    remove: (row) => change({ gone: [...state.recipe.gone, row] }),
    spare: (row) => change({ spared: [...state.recipe.spared, row] }),
    menu: openMenu,
  },
  (total) => {
    const none = $("#none");
    none.hidden = total > 0 || !summary;
    none.textContent = find ? t("Nada coincide con «{0}».", find) : matching() && state.recipe.match.keep !== "all" ? t("Ningún renglón cumple. Revisa que las columnas elegidas digan lo mismo.") : t("No hay renglones.");
  },
);

/* ---------- one column ---------- */
const KIND_NAMES: Record<Kind, Text> = { text: "Texto", name: "Nombre de persona", phone: "Teléfono", email: "Correo", date: "Fecha", number: "Cantidad", code: "CURP o RFC", zip: "Código postal" };
const menu = $("#column-menu");
let menuFrom = "";
function closeMenu(focus = false): void {
  if (menu.hidden) return;
  menu.hidden = true;
  if (focus) document.querySelector<HTMLElement>(`[data-column="${CSS.escape(menuFrom)}"]`)?.focus();
}
function openMenu(column: Shown, from: HTMLElement): void {
  if (!menu.hidden && menuFrom === column.id) return closeMenu();
  menuFrom = column.id;
  const { recipe } = state;
  const { columns } = summary!;
  const at = columns.findIndex(({ id }) => id === column.id);
  const run = (next: Partial<Recipe>) => {
    closeMenu(true);
    change(next);
  };
  const name = el("input", { type: "text", value: column.name });
  name.addEventListener("change", () => change({ names: name.value.trim() ? { ...recipe.names, [column.id]: name.value.trim() } : without(recipe.names, column.id) }));
  name.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    name.blur();
    closeMenu(true);
  });
  const kind = el("select", {}, ...KINDS.map((one) => el("option", { value: one }, t(KIND_NAMES[one]))));
  kind.value = column.kind;
  kind.addEventListener("change", () => run({ kinds: { ...recipe.kinds, [column.id]: kind.value as Kind } }));
  const into = el("select", {}, el("option", { value: "" }, t("Elige una columna")), ...columns.filter(({ id }) => id !== column.id && !id.startsWith("·origin")).map((one) => el("option", { value: one.id }, one.name)));
  into.addEventListener("change", () => into.value && run({ join: { ...recipe.join, [column.id]: into.value } }));
  const move = (step: number) => {
    const all = columns.map(({ id }) => id);
    all.splice(at + step, 0, ...all.splice(at, 1));
    run({ order: all });
  };
  const sort = (down: boolean) => run({ sort: recipe.sort?.by === column.id && recipe.sort.down === down ? null : { by: column.id, down } });
  const act = (label: string, d: string, click: () => void, off = false, on = false) => el("button", { type: "button", class: "act", disabled: off, "aria-pressed": on ? "true" : undefined, onclick: click }, line(d, 18), label);
  const words = column.kind === "number" || column.kind === "date" ? [t("De menor a mayor"), t("De mayor a menor")] : [t("De la A a la Z"), t("De la Z a la A")];
  const split = (key: string) => {
    const joined = Object.entries(recipe.join).filter(([, target]) => target === column.id);
    run(joined.length ? { join: Object.fromEntries(Object.entries(recipe.join).filter(([, target]) => target !== column.id)) } : { apart: [...recipe.apart, key] });
  };
  menu.replaceChildren(
    el("div", { class: "menu-top" }, kindIcon(column.kind, 22), el("label", { class: "field" }, el("span", { class: "sr" }, t("Nombre de la columna")), name)),
    el("label", { class: "field" }, t("Qué contiene"), kind),
    el("div", { class: "acts-two" },
      act(words[0], "M12 19V5M7 10l5-5 5 5", () => sort(false), false, recipe.sort?.by === column.id && !recipe.sort.down),
      act(words[1], "M12 5v14M7 14l5 5 5-5", () => sort(true), false, recipe.sort?.by === column.id && recipe.sort.down),
      act(t("Mover a la izquierda"), "M19 12H5M10 7l-5 5 5 5", () => move(-1), at === 0),
      act(t("Mover a la derecha"), "M5 12h14M14 7l5 5-5 5", () => move(1), at === columns.length - 1)),
    !column.id.startsWith("·origin") && !matching() && columns.length > 1 && el("label", { class: "field" }, t("Juntar dentro de"), into) || "",
    column.from.length > 1 && el("div", { class: "from" }, el("b", {}, t("Junta estas columnas")), ...column.from.map(({ key, file, title }, place) => el("div", {}, el("span", {}, title, el("small", {}, file)), place > 0 && el("button", { type: "button", class: "link", onclick: () => split(key) }, t("Separar"))))) || "",
    act(t("Ocultar esta columna"), "M4 4l16 16M9.500 5.500A9 9 0 0 1 12 5c5.500 0 8.500 7 8.500 7a15 15 0 0 1-2.500 3.500M6.500 7.500A15 15 0 0 0 3.500 12s3 7 8.500 7a8.500 8.500 0 0 0 4-1", () => run({ hidden: [...recipe.hidden, column.id], names: { ...recipe.names, [column.id]: column.name } }), columns.length === 1),
  );
  menu.hidden = false;
  const place = from.getBoundingClientRect();
  const width = menu.offsetWidth;
  menu.style.left = `${Math.max(8, Math.min(place.left, innerWidth - width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(place.bottom + 6, innerHeight - menu.offsetHeight - 8))}px`;
  name.focus({ preventScroll: true });
}
document.addEventListener("pointerdown", (event) => {
  const target = event.target as Element;
  if (!target.closest("#column-menu") && !target.closest(".head")) closeMenu();
});
document.addEventListener("keydown", (event) => event.key === "Escape" && closeMenu(true));
$("#table").addEventListener("scroll", () => closeMenu());

function drawHidden(): void {
  const { hidden, names: called } = state.recipe;
  $("#hidden-box").hidden = !hidden.length;
  $("#hidden-list").replaceChildren(...hidden.map((id) => el("button", { type: "button", class: "chip", title: t("Mostrar"), onclick: () => change({ hidden: hidden.filter((one) => one !== id) }) }, called[id] ?? id, line("M12 6v12M6 12h12", 15))));
}

/* ---------- saving ---------- */
const save = $<HTMLButtonElement>("#save");
const NAMES: Record<Out, Text> = { xlsx: "lista-limpia", csv: "lista-limpia", vcf: "contactos" };
save.addEventListener("click", () => void work(save, t("Listo"), async () => {
  while (running) await new Promise((resolve) => setTimeout(resolve, 60));
  const { blob, amount: total } = await ask({ kind: "build", out: prefs.out, aside: prefs.aside });
  await saveFile(`${t(NAMES[prefs.out])}.${prefs.out}`, blob);
  unsaved = false;
  if (prefs.out === "vcf") toast(count(total, "{0} contacto. Abre el archivo en tu celular para agregarlo.", "{0} contactos. Abre el archivo en tu celular para agregarlos."));
}));
save.addEventListener("settled", drawSave);
function drawSave(): void {
  const vcf = prefs.out === "vcf";
  const ready = !!summary?.counts.all && (!vcf || summary.cards);
  save.disabled = !ready;
  if (!save.dataset.state) $("span", save).textContent = summary && ready && !vcf ? t("Descargar {0}", rowsText(summary.counts.all)) : t("Descargar");
  $("#aside-row").hidden = prefs.out !== "xlsx" || !summary?.removed;
    const note = $("#out-note");
  const doubts = summary?.counts.doubt ?? 0;
  const text = !summary ? "" : vcf && !summary.cards ? t("Para guardar contactos hace falta una columna de teléfonos o de correos.") : vcf ? t("Un archivo VCF con todos. Al abrirlo en tu celular o en Google Contactos, se agregan juntos.") : doubts ? t("Por revisar: {0}. Se guarda como está.", rowsText(doubts)) : "";
  note.hidden = !text;
  note.textContent = text;
}
addEventListener("beforeunload", (event) => {
  const { edits, same, different } = state.recipe;
  if (unsaved && Object.keys(edits).length + same.length + different.length) event.preventDefault();
});

function draw(): void {
  const on = !!summary;
  const open = state.sheets.length > 0;
  $("#start").hidden = open;
  $("#look").hidden = !on;
  $("#table").hidden = !on;
  $("#says").hidden = !on;
  $("#none").hidden = on || !open;
  if (!on) $("#none").textContent = t("Activa al menos una lista.");
  $<HTMLFieldSetElement>("#options").disabled = !on;
  $("#lists-total").textContent = on && summary!.total !== summary!.counts.all ? t("{0} en total", amount(summary!.total)) : "";
  if (on) drawViews();
  drawMatch();
  drawClean();
  drawDupes();
  drawAsk();
  drawHidden();
  drawSave();
}
drawChoices();
draw();
