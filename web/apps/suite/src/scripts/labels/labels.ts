import { count, HERE, LANG, LOCALE, t, type Text } from "../../lib/i18n";
import { fileName, saveFile } from "../../lib/files";
import { openPhoto } from "../../lib/image/open";
import { BADGES, INK, LABELS, follow, lost, newId, over, readDesign, resize, template, usesNumber, type Design, type Item, type TemplateId, type TextItem } from "../../lib/labels/design";
import { wordsOf, type Problem } from "../../lib/labels/paint";
import { SAMPLES } from "../../lib/labels/sample";
import { CUT, FREE, layoutOf, places, ROLL, stockOf, type Layout, type PaperName, type Stock } from "../../lib/labels/sheets";
import { addPhotos, drawLabel, drawSheet, loadStudio, makePdf, photoCount, preparePictures, review, type Job } from "../../lib/labels/studio";
import { columnsOf, hasHead, splitText, startOf, toTable, toText, type Sheet, type Table } from "../../lib/labels/table";
import { fileKind } from "../../lib/tasks";
import { takeFiles } from "../files";
import { startWith } from "../start";
import { $, bindSeg, bindToggle, el, History, line, store, toast, typing } from "../ui";
import { Editor } from "./editor";

const app = $("#app");
const badges = app.dataset.mode === "badges";
const KEY = badges ? "holi.badges" : "holi.labels";
const COLORS: [string, Text][] = [["#4b3fd0", "Violeta"], ["#c8341f", "Rojo"], ["#0f7a3d", "Verde"], ["#0b63b5", "Azul"], ["#17151f", "Negro"]];
const MOST = 5000;

interface State {
  table: Table;
  head: boolean;
  design: Design;
  template: TemplateId;
  /** Changed by hand, so a new list or size adapts it instead of starting over. */
  touched: boolean;
  color: string;
  event: string;
  stock: string;
  own: [width: number, height: number];
  paper: PaperName;
  /** A number, "fill" for a whole sheet of each one, or the name of a column. */
  copies: string;
  first: number;
  skip: number;
  cuts: boolean;
  gap: number;
  move: [x: number, y: number];
}

/* ---------- where it starts ---------- */
const column = (at: number) => t("Columna {0}", at);
const sampleTable = (): Table => toTable(SAMPLES[LANG][badges ? "badges" : "labels"], true, column);
/** The same list of the example in this language, when what was saved is the example in another one. */
function twin(rows: string[][]): Table | null {
  const same = (list: string[][]) => list.slice(1).join("\n") === rows.join("\n");
  for (const [id, lists] of Object.entries(SAMPLES)) {
    const kind = (["badges", "labels", "address"] as const).find((one) => same(lists[one]));
    if (kind) return id === LANG ? null : toTable(SAMPLES[LANG][kind], true, column);
  }
  return null;
}
const say = (event: string) => ({ event });
const sizeOf = (stock: string, own: [number, number]): Stock => stockOf(stock) ?? { id: "own", name: "", width: own[0], height: own[1] };

function fresh(): State {
  const table = sampleTable();
  const stock = badges ? "wide" : "5163";
  const { width, height } = stockOf(stock)!;
  const [color, event, first] = [badges ? "#4b3fd0" : "#17151f", t("Congreso 2027"), badges ? "band" : ("side" as TemplateId)] as const;
  return {
    table, head: true, color, event, stock, template: first, touched: false,
    design: template(first, width, height, table.head, color, say(event)),
    own: [90, 60], paper: HERE.paper, copies: "1", first: 1, skip: 0, cuts: true, gap: 0, move: [0, 0],
  };
}
function restore(): State {
  const base = fresh();
  const raw = store.read<Partial<State>>(KEY);
  if (!raw || typeof raw !== "object") return base;
  const design = readDesign(raw.design);
  const table = raw.table;
  const good = Array.isArray(table?.head) && Array.isArray(table?.rows) && table.head.length > 0 && table.rows.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "string"));
  if (!design || !good) return base;
  const number = (value: unknown, low: number, high: number, or: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : or);
  const color = typeof raw.color === "string" && /^#[\da-f]{6}$/i.test(raw.color) ? raw.color : base.color;
  const own: [number, number] = [number(raw.own?.[0], 10, 280, 90), number(raw.own?.[1], 8, 280, 60)];
  const stock = raw.stock === "own" || (typeof raw.stock === "string" && stockOf(raw.stock)) ? raw.stock! : base.stock;
  const { width, height } = sizeOf(stock, own);
  const made: State = {
    table: { head: table!.head.map(String), rows: table!.rows.slice(0, MOST) }, head: raw.head !== false, touched: !!raw.touched, color, own, stock,
    design: Math.abs(design.w - width) + Math.abs(design.h - height) > 0.05 ? resize(design, width, height) : design,
    template: [...BADGES, ...LABELS].includes(raw.template as TemplateId) ? raw.template! : base.template,
    event: typeof raw.event === "string" ? raw.event : base.event,
    paper: raw.paper === "a4" || raw.paper === "letter" ? raw.paper : base.paper,
    copies: typeof raw.copies === "string" ? raw.copies : "1",
    first: number(raw.first, 0, 9_999_999, 1), skip: number(raw.skip, 0, 200, 0), cuts: raw.cuts !== false, gap: number(raw.gap, 0, 30, 0),
    move: [number(raw.move?.[0], -15, 15, 0), number(raw.move?.[1], -15, 15, 0)],
  };
  const list = made.touched ? null : twin(made.table.rows);
  return list ? { ...made, table: list, event: base.event, design: template(made.template, width, height, list.head, color, say(base.event)) } : made;
}

let state = restore();
/** Row on screen, sheet on screen, part being edited. */
let row = 0;
let page = 0;
let view: "one" | "sheet" = "one";
let picked: string | null = null;
let listView: "rows" | "text" = "rows";
let ready = false;
let file: { name: string; sheets: Sheet[] } | null = null;

const history = new History(state, (value) => {
  state = value;
  if (!state.design.items.some((item) => item.id === picked)) picked = null;
  refresh(true);
});
function put(change: Partial<State>, key = "") {
  state = { ...state, ...change };
  history.put(state, key);
  refresh();
}
const setDesign = (design: Design, key = "") => put({ design, touched: true }, key);
function setItem(item: Item, key = "") {
  const before = state.design.items.find(({ id }) => id === item.id);
  const design = { ...state.design, items: state.design.items.map((one) => (one.id === item.id ? item : one)) };
  // The name of the event outlives a change of template.
  const event = before?.kind === "text" && item.kind === "text" && before.text === state.event && before.text !== item.text;
  if (event) put({ design, event: (item as TextItem).text }, key);
  else setDesign(design, key);
}

/* ---------- list ---------- */
/** Another list: the design keeps its look and moves to the columns that play the same part. */
function setTable(table: Table, head = state.head, key = "") {
  const extra = table.rows.length - MOST;
  if (extra > 0) {
    table = { ...table, rows: table.rows.slice(0, MOST) };
    toast(t("Se usan los primeros {0}. Quedaron fuera {1}.", MOST.toLocaleString(LOCALE), extra.toLocaleString(LOCALE)));
  }
  const same = table.head.join("\n") === state.table.head.join("\n");
  const { w, h } = state.design;
  const design = same ? state.design : state.touched ? follow(state.design, state.table.head, table.head) : template(state.template, w, h, table.head, state.color, say(state.event));
  if (!same && !state.touched) picked = null;
  const copies = /^\d+$|^fill$/.test(state.copies) || table.head.includes(state.copies) ? state.copies : "1";
  row = Math.min(row, Math.max(0, table.rows.length - 1));
  put({ table, head, design, copies }, key);
}
function useSheet(at: number) {
  const { rows, head } = startOf(file!.sheets[at].rows);
  row = page = 0;
  setTable(toTable(rows, head, column), head);
  const box = $<HTMLSelectElement>("#sheets");
  $("#sheets-box").hidden = file!.sheets.length < 2;
  box.replaceChildren(...file!.sheets.map(({ name }, index) => el("option", { value: String(index), selected: index === at }, name)));
}
async function openList(chosen: File) {
  try {
    const { openTable } = await import("../../lib/lists/read");
    const { sheets } = await openTable(chosen);
    if (!sheets.length) return toast(t("Ese archivo no tiene datos."));
    file = { name: chosen.name, sheets };
    useSheet(0);
    toast(count(state.table.rows.length, "Listo: {0} renglón", "Listo: {0} renglones"));
  } catch (error) {
    const why = error instanceof Error ? error.message : "";
    console.error(error);
    toast(
      why === "locked" ? t("Ese archivo tiene contraseña. Quítasela en Excel y ábrelo de nuevo.")
      : why === "xlsb" || why === "ancient" ? t("Ese formato de Excel no se puede abrir. Guárdalo como XLSX y ábrelo de nuevo.")
      : why === "big" ? t("Ese archivo es demasiado grande para abrirlo aquí.")
      : t("No pudimos leer ese archivo. Prueba con XLSX o CSV."),
    );
  }
}
function pasteList(text: string) {
  const rows = splitText(text);
  if (!rows.length) return;
  const head = hasHead(rows);
  row = page = 0;
  file = null;
  setTable(toTable(rows, head, column), head);
  $("#sheets-box").hidden = true;
}

let listed: Table | null = null;
function drawList(force: boolean) {
  const { table } = state;
  $("#count").textContent = String(table.rows.length);
  $("#rows").hidden = listView !== "rows";
  $("#add-row").hidden = listView !== "rows";
  $("#paste").hidden = listView !== "text";
  segs.how.set(listView);
  heads(state.head);
  const box = $<HTMLTextAreaElement>("#text");
  if (listView === "text" && (force || document.activeElement !== box)) box.value = state.head ? toText(table) : toText({ head: table.rows[0] ?? [], rows: table.rows.slice(1) });
  const found = columnsOf(table.head);
  if (listed !== table && listView === "rows") {
    const [name, more] = [found.name ?? 0, table.head.map((_, at) => at).filter((at) => at !== (found.name ?? 0))];
    $("#rows").replaceChildren(
      ...table.rows.map((cells, at) =>
        el("button", { type: "button", class: "one", "data-row": at }, el("i", {}, String(at + 1)), el("span", {}, el("b", {}, cells[name] || t("Sin nombre")), el("small", {}, more.map((index) => cells[index]).filter(Boolean).join(" · ")))),
      ),
    );
    listed = table;
  }
  $("#rows").querySelectorAll<HTMLElement>("[aria-pressed=true]").forEach((one) => one.setAttribute("aria-pressed", "false"));
  const one = $("#rows").children[row] as HTMLElement | undefined;
  one?.setAttribute("aria-pressed", "true");

  const cells = table.rows[row];
  $("#row-box").hidden = !cells || listView !== "rows";
  if (cells) {
    $("#row-title").textContent = cells[found.name ?? 0] || t("Sin nombre");
    const fields = $("#row-fields");
    const titles = table.head.join("\n");
    if (fields.dataset.head !== titles || fields.childElementCount !== table.head.length) {
      fields.dataset.head = titles;
      fields.replaceChildren(
        ...table.head.map((title, at) =>
          el("label", { class: "field" }, title, el("input", {
            type: "text", autocomplete: "off",
            oninput: (event: Event) => {
              const rows = [...state.table.rows];
              rows[row] = state.table.head.map((_, index) => (index === at ? (event.target as HTMLInputElement).value : (rows[row][index] ?? "")));
              setTable({ ...state.table, rows }, state.head, `cell ${row} ${at}`);
            },
          })),
        ),
      );
    }
    fields.querySelectorAll("input").forEach((input, at) => {
      if (input.value !== (cells[at] ?? "")) input.value = cells[at] ?? "";
    });
  }
  const wants = state.design.items.some((item) => item.kind === "photo");
  $("#photos-box").hidden = !wants;
  $("#photos-count").textContent = photoCount() ? String(photoCount()) : "";
}
function showRow(at: number) {
  row = Math.max(0, Math.min(state.table.rows.length - 1, at));
  refresh();
  ($("#rows").children[row] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
}

/* ---------- sheets ---------- */
const stock = () => sizeOf(state.stock, state.own);
const isRoll = () => ROLL.some(({ id }) => id === state.stock);
const layout = (): Layout | null => layoutOf(stock(), state.paper, isRoll(), state.gap);
function job(): Job | null {
  const made = layout();
  if (!made) return null;
  const { table, copies, design, first, move } = state;
  const at = table.head.indexOf(copies);
  const times = table.rows.map((cells) => (at >= 0 ? Math.max(0, Math.min(1000, Math.round(Number((cells[at] ?? "").replace(/[^\d.]/g, "")) || 0))) : copies === "fill" ? made.perPage : Math.max(1, Number(copies) || 1)));
  const free = !stock().sheet;
  return { design, table, first, layout: made, places: places(times, isRoll() ? 0 : Math.min(state.skip, made.perPage - 1)), cuts: free && !isRoll() && state.cuts, round: stock().round ?? 0, move };
}

/* ---------- drawing ---------- */
const editor = new Editor({
  select(id) {
    if (picked === id) return;
    picked = id;
    refresh();
  },
  preview(item) {
    paintOne({ ...state.design, items: state.design.items.map((one) => (one.id === item.id ? item : one)) });
  },
  done: (item) => setItem(item, `move ${item.id}`),
  remove,
  edit() {
    const box = document.querySelector<HTMLElement>("#inspect textarea, #inspect input");
    box?.focus();
    if (box instanceof HTMLTextAreaElement) box.select();
  },
});
const KINDS: Record<Item["kind"], Text> = { text: "Texto", qr: "Código QR", bars: "Código de barras", photo: "Foto", image: "Imagen", box: "Forma" };

/** Width of the drawing on screen, so the whole of it is seen. */
function room([wide, tall]: [number, number]): number {
  const box = $("#view");
  const style = getComputedStyle(box);
  const free = [box.clientWidth - parseFloat(style.paddingLeft) * 2, box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)];
  return Math.max(120, Math.min(free[0], (free[1] * wide) / tall, 760));
}
function paintOne(design: Design): Map<string, Problem> {
  const { table, first } = state;
  const width = room([design.w, design.h]);
  const board = $("#board");
  board.style.width = `${width}px`;
  board.style.height = `${(width * design.h) / design.w}px`;
  board.style.borderRadius = `${((stock().round ?? 0) / design.w) * width}px`;
  return drawLabel($<HTMLCanvasElement>("#canvas"), width, design, table, row, first);
}
function drawStage() {
  const now = job();
  $("#board").hidden = view !== "one";
  $("#paper-view").hidden = view !== "sheet" || !now;
  $("#view").classList.toggle("scroll", view === "sheet");
  segs.look.set(view);
  const total = view === "one" ? state.table.rows.length : now ? Math.max(1, Math.ceil(now.places.length / now.layout.perPage)) : 1;
  page = Math.min(page, total - 1);
  const at = view === "one" ? row : page;
  $("#where").textContent = total ? t("{0} de {1}", at + 1, total) : "";
  $<HTMLButtonElement>("#prev").disabled = at <= 0;
  $<HTMLButtonElement>("#next").disabled = at >= total - 1;
  if (!ready) return;
  if (view === "one") {
    const found = paintOne(state.design);
    editor.render(state.design.items, [state.design.w, state.design.h], picked, (item) => `${t(KINDS[item.kind])}: ${wordsOf(item, state.table, row, state.first).slice(0, 60)}`, new Set(found.keys()));
    void preparePictures(state.design, state.table, [row], state.first).then((more) => more && drawStage());
    return;
  }
  if (!now) return;
  const [wide, tall] = now.layout.page;
  const width = Math.min(720, $("#view").clientWidth - 40, wide > tall ? 720 : 620);
  const paper = $("#paper-view");
  paper.style.width = `${width}px`;
  paper.style.height = `${(width * tall) / wide}px`;
  drawSheet($<HTMLCanvasElement>("#sheet"), width, now, page);
  const rows = now.places.slice(page * now.layout.perPage, (page + 1) * now.layout.perPage);
  $("#spots").replaceChildren(
    ...rows.flatMap((index, place) => {
      if (index === null) return [];
      const [x, y] = now.layout.at(place);
      const name = state.table.rows[index][columnsOf(state.table.head).name ?? 0] || t("Sin nombre");
      const spot = el("button", { type: "button", class: "spot", "aria-label": t("Abrir {0}", name), title: name, onclick: () => { view = "one"; showRow(index); } });
      Object.assign(spot.style, { left: `${(x / wide) * 100}%`, top: `${(y / tall) * 100}%`, width: `${(now.layout.cell[0] / wide) * 100}%`, height: `${(now.layout.cell[1] / tall) * 100}%` });
      return [spot];
    }),
  );
  const seen = [...new Set(rows.filter((index): index is number => index !== null))];
  void preparePictures(state.design, state.table, seen, state.first).then((more) => more && drawStage());
}

/* ---------- what may go wrong ---------- */
let checking = 0;
let later = 0;
const NOTES: Record<Problem, [one: Text, many: Text]> = {
  small: ["El texto de {0} quedó muy chico", "El texto quedó muy chico en {0}, como {1}"],
  tiny: ["El código de {0} es muy chico y puede fallar", "El código es muy chico y puede fallar en {0}, como {1}"],
  long: ["El texto de {0} no cabe en un código QR", "El texto no cabe en un código QR en {0}, como {1}"],
  letters: ["El código de barras de {0} no acepta acentos, ñ ni emojis", "El código de barras no acepta acentos, ñ ni emojis en {0}, como {1}"],
  photo: ["Falta la foto de {0}", "Faltan las fotos de {0}, como {1}"],
};
function check() {
  clearTimeout(later);
  const mine = ++checking;
  later = window.setTimeout(async () => {
    const { design, table, first } = state;
    const found = new Map<Problem, number[]>();
    for (let from = 0; from < table.rows.length; ) {
      const until = performance.now() + 24;
      // A slow device does fewer rows each time and never freezes.
      while (from < table.rows.length && performance.now() < until) {
        review(design, table, [from], first).forEach((rows, problem) => found.set(problem, [...(found.get(problem) ?? []), ...rows]));
        from++;
      }
      await new Promise((done) => setTimeout(done));
      if (mine !== checking) return;
    }
    const name = (at: number) => table.rows[at][columnsOf(table.head).name ?? 0] || t("el renglón {0}", at + 1);
    const missing = lost(design, table.head);
    $("#problems").replaceChildren(
      ...missing.slice(0, 1).map((title) => {
        const item = design.items.find((one) => "text" in one && one.text.includes(`{${title}}`));
        return el("button", { type: "button", onclick: () => { view = "one"; picked = item?.id ?? null; refresh(); } }, t("El diseño usa «{0}», que no está en tu lista", title));
      }),
      ...[...found].map(([problem, rows]) =>
        el("button", { type: "button", onclick: () => { view = "one"; showRow(rows[0]); } }, rows.length === 1 ? t(NOTES[problem][0], name(rows[0])) : t(NOTES[problem][1], rows.length, name(rows[0]))),
      ),
    );
  }, 350);
}

/* ---------- the part being edited ---------- */
function remove(id: string) {
  picked = null;
  setDesign({ ...state.design, items: state.design.items.filter((item) => item.id !== id) });
}
function inspect() {
  const box = $("#inspect");
  const item = state.design.items.find(({ id }) => id === picked);
  box.hidden = !item;
  $("#setup").hidden = !!item;
  if (!item) {
    box.replaceChildren();
    box.dataset.item = "";
    return;
  }
  const same = box.dataset.item === `${item.id} ${item.kind} ${state.table.head.join("\n")}`;
  // Fields being used stay as they are; the rest follows what changed on the drawing.
  if (same) {
    box.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-key]").forEach((field) => {
      const value = String((item as unknown as Record<string, unknown>)[field.dataset.key!]);
      if (field !== document.activeElement && field.value !== value) field.value = value;
    });
    box.querySelectorAll<HTMLElement>("[data-flag]").forEach((button) => {
      const [key, value] = button.dataset.flag!.split("=");
      const now = (item as unknown as Record<string, unknown>)[key];
      button.setAttribute("aria-pressed", String(value === undefined ? !!now : String(now) === value));
    });
    return;
  }
  box.dataset.item = `${item.id} ${item.kind} ${state.table.head.join("\n")}`;
  const now = () => state.design.items.find(({ id }) => id === item.id)!;
  const set = (change: Record<string, unknown>, key = "") => setItem({ ...now(), ...change } as Item, key && `${key} ${item.id}`);
  const parts: HTMLElement[] = [];
  const section = (...inside: (Node | string)[]) => parts.push(el("div", { class: "sec" }, ...inside));
  const flag = (name: Text, mark: Node | string, key: string, value?: string) =>
    el("button", { type: "button", class: "tile", "data-flag": value === undefined ? key : `${key}=${value}`, "aria-label": t(name), title: t(name), onclick: () => set({ [key]: value ?? !(now() as unknown as Record<string, unknown>)[key] }) }, mark);

  const top = el("div", { class: "stack" }, el("h2", {}, t(KINDS[item.kind]), el("button", { type: "button", class: "link", onclick: () => { picked = null; refresh(); } }, t("Listo"))));
  if ("text" in item) {
    const area = el("textarea", { class: "", "data-key": "text", value: item.text, rows: 3, oninput: () => set({ text: area.value }, "text") });
    const insert = (mark: string) => {
      const [from, to] = document.activeElement === area || area.dataset.used ? [area.selectionStart, area.selectionEnd] : [area.value.length, area.value.length];
      // A photo or a code says one thing, so the column takes its place.
      if (item.kind !== "text") area.value = mark;
      else area.setRangeText(mark, from, to, "end");
      area.dataset.used = "yes";
      area.focus();
      set({ text: area.value });
    };
    area.addEventListener("focus", () => (area.dataset.used = "yes"));
    top.append(
      el("label", { class: "field" }, t(item.kind === "text" ? "Qué dice" : item.kind === "photo" ? "De qué columna sale" : "Qué contiene"), area),
      el("div", { class: "chips", role: "group", "aria-label": t("Insertar una columna") },
        ...state.table.head.map((title) => el("button", { type: "button", class: "chip", title: t("Insertar {0}", title), onclick: () => insert(`{${title}}`) }, title)),
        item.kind !== "photo" && el("button", { type: "button", class: "chip", title: t("Insertar el número de cada una"), onclick: () => insert("{###}") }, t("Número 1, 2, 3"))),
    );
  }
  section(top);
  if (item.kind === "text") {
    const icon = (d: string) => line(d, 20);
    section(
      el("div", { class: "marks" }, flag("Negrita", "N", "bold"), flag("Letra Holi", "Aa", "display"), flag("Mayúsculas", "AA", "upper")),
      el("div", { class: "marks" }, flag("A la izquierda", icon("M5 6h14M5 12h9M5 18h12"), "align", "left"), flag("Al centro", icon("M5 6h14M7.500 12h9M6 18h12"), "align", "center"), flag("A la derecha", icon("M5 6h14M10 12h9M7 18h12"), "align", "right")),
      el("div", { class: "marks" }, flag("Arriba", icon("M5 5h14M12 19V9M8.500 12.500L12 9l3.500 3.500"), "valign", "top"), flag("En medio", icon("M5 12h14M12 3v5M12 21v-5"), "valign", "middle"), flag("Abajo", icon("M5 19h14M12 5v10M8.500 11.500L12 15l3.500-3.500"), "valign", "bottom")),
      el("label", { class: "field" }, t("Tamaño máximo de letra"), number("size", 4, 300, 1)),
      el("p", { class: "note" }, t("Si un nombre es largo, la letra baja sola hasta que quepa.")),
    );
  }
  if (item.kind === "image")
    section(el("div", { class: "tools" }, flag("Completa", t("Completa"), "fit", "contain"), flag("Llenar", t("Llenar"), "fit", "cover")));
  if ("color" in item) {
    const own = el("input", { type: "color", value: item.color, "aria-label": t("Otro color"), oninput: () => set({ color: own.value }, "color") });
    const colors = [...new Set([INK, "#ffffff", "#4c485a", state.color])].slice(0, 4);
    section(
      el("h2", {}, t("Color")),
      el("div", { class: "g6" },
        ...colors.map((color) => {
          const button = el("button", { type: "button", class: "sw press", "data-flag": `color=${color}`, "aria-label": color, onclick: () => set({ color }) });
          button.style.background = color;
          return button;
        }),
        el("label", { class: "sw own" }, own)),
      ...(item.kind === "qr" || item.kind === "bars" ? [el("p", { class: "note" }, t("Usa un color oscuro: los códigos claros no se leen."))] : []),
    );
  }
  if (item.kind === "photo" || item.kind === "box") {
    const range = el("input", { type: "range", min: 0, max: 50, "data-key": "round", value: String(item.round), "aria-label": t("Esquinas redondas"), oninput: () => { range.style.setProperty("--p", `${Number(range.value) * 2}%`); set({ round: Number(range.value) }, "round"); } });
    range.style.setProperty("--p", `${item.round * 2}%`);
    section(el("h2", {}, t("Esquinas redondas")), range);
  }
  function number(key: string, least: number, most: number, step: number) {
    const field: HTMLInputElement = el("input", {
      type: "number", inputMode: "decimal", min: String(least), max: String(most), step: String(step), "data-key": key, value: String((item as unknown as Record<string, unknown>)[key]),
      oninput: () => {
        const value = field.valueAsNumber;
        if (value >= least && value <= most) set(item!.kind === "qr" && (key === "w" || key === "h") ? { w: value, h: value } : { [key]: value }, key);
      },
    });
    return field;
  }
  const move = (to: "front" | "back") => {
    const items = state.design.items.filter(({ id }) => id !== item.id);
    setDesign({ ...state.design, items: to === "front" ? [...items, now()] : [now(), ...items] });
  };
  const copy = () => {
    const id = newId(state.design.items);
    picked = id;
    setDesign({ ...state.design, items: [...state.design.items, { ...now(), id, x: now().x + 3, y: now().y + 3 }] });
  };
  section(
    el("h2", {}, t("Lugar y tamaño"), el("span", { class: "v" }, "mm")),
    el("div", { class: "four" }, ...([["x", "X", -300], ["y", "Y", -300], ["w", "Ancho", 0.3], ["h", "Alto", 0.3]] as const).map(([key, name, least]) => el("label", { class: "field" }, key === "x" || key === "y" ? name : t(name as Text), number(key, least, 400, 0.5)))),
    el("div", { class: "tools" },
      el("button", { type: "button", class: "quiet", onclick: () => set({ x: Math.round(((state.design.w - now().w) / 2) * 100) / 100 }) }, t("Centrar")),
      el("button", { type: "button", class: "quiet", onclick: copy }, t("Duplicar")),
      el("button", { type: "button", class: "quiet", onclick: () => move("front") }, t("Al frente")),
      el("button", { type: "button", class: "quiet", onclick: () => move("back") }, t("Al fondo")),
      el("button", { type: "button", class: "quiet out", onclick: () => remove(item.id) }, t("Eliminar"))),
  );
  box.replaceChildren(...parts);
  inspect();
}

/* ---------- the design as a whole ---------- */
const NAMES: Record<TemplateId, Text> = { band: "Franja", clean: "Limpia", color: "A color", photo: "Con foto", plain: "Dirección", side: "Con QR", price: "Precio", centre: "Nombre" };
function useTemplate(id: TemplateId) {
  const { width, height } = stock();
  picked = null;
  put({ template: id, touched: false, design: template(id, width, height, state.table.head, state.color, say(state.event)) });
}
function useColor(color: string, key = "") {
  if (!state.touched) return put({ color, design: template(state.template, state.design.w, state.design.h, state.table.head, color, say(state.event)) }, key);
  const swap = (value: string) => (value === state.color ? color : value);
  const [before, after] = [over(state.color), over(color)];
  // Words written over the old colour turn black or white with it.
  const boxes = state.design.items.filter((item) => item.kind === "box" && item.color === state.color);
  const inside = (item: Item) => boxes.some((box) => item.x >= box.x - 0.1 && item.y >= box.y - 0.1 && item.x + item.w <= box.x + box.w + 0.1 && item.y + item.h <= box.y + box.h + 0.1);
  put({
    color,
    design: { ...state.design, back: swap(state.design.back), items: state.design.items.map((item) => (!("color" in item) ? item : item.kind === "text" && item.color === before && before !== after && inside(item) ? { ...item, color: after } : { ...item, color: swap(item.color) })) },
  }, key);
}
function useStock(change: Partial<Pick<State, "stock" | "own">>, key = "") {
  const next = { stock: state.stock, own: state.own, ...change };
  const { width, height } = sizeOf(next.stock, next.own);
  const design = state.touched ? resize(state.design, width, height) : template(state.template, width, height, state.table.head, state.color, say(state.event));
  if (!state.touched) picked = null;
  put({ ...next, design }, key);
}
const measure = (one: Stock) => {
  const n = (value: number) => (Math.round(value) / 10).toLocaleString(LOCALE);
  return `${n(one.width)} × ${n(one.height)} cm`;
};
function fillStocks() {
  const option = (one: Stock) => el("option", { value: one.id }, [one.name && (one.sheet ? one.name : t(one.name as Text)), one.sheet && t("{0} por hoja", one.sheet.columns * one.sheet.rows), measure(one)].filter(Boolean).join(" · "));
  const group = (label: Text, all: Stock[]) => el("optgroup", { label: t(label) }, ...all.map(option));
  const badgeSheets = ["5392", "5395", "L4785"];
  const free = FREE.filter(({ id }) => badges !== ["small", "medium", "large"].includes(id));
  const sheets = (paper: PaperName) => CUT.filter((one) => one.sheet!.paper === paper && badges === badgeSheets.includes(one.id));
  const plain = el("optgroup", { label: t("Papel normal, para recortar") }, ...free.map(option), el("option", { value: "own" }, t("Otra medida")));
  const ready = [group("Hojas troqueladas carta", sheets("letter")), group("Hojas troqueladas A4", sheets("a4"))];
  $("#stock").replaceChildren(...(badges ? [plain, ...ready] : [...ready, plain, group("Impresora de etiquetas", ROLL)]));
}
let drawnTemplates = "";
function drawTemplates() {
  if (!ready) return;
  const ids = badges ? BADGES : LABELS;
  const { width, height } = stock();
  const key = [width, height, state.color, state.event, state.table.head.join("\n"), state.table.rows[0]?.join("\n"), photoCount()].join("|");
  if (key !== drawnTemplates) {
    drawnTemplates = key;
    const scale = Math.min(62 / width, 62 / height);
    $("#templates").replaceChildren(
      ...ids.map((id) => {
        const canvas = el("canvas", { "aria-hidden": "true" });
        canvas.style.width = `${width * scale}px`;
        drawLabel(canvas, width * scale, template(id, width, height, state.table.head, state.color, say(state.event)), state.table, 0, state.first);
        return el("button", { type: "button", class: "tile", value: id, "aria-label": t(NAMES[id]), title: t(NAMES[id]), onclick: () => useTemplate(id) }, canvas);
      }),
    );
  }
  $("#templates").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(!state.touched && button.value === state.template)));
}
function drawSetup() {
  drawTemplates();
  $("#colors").querySelectorAll<HTMLButtonElement>("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === state.color)));
  $("#colors .own").dataset.on = String(!COLORS.some(([color]) => color === state.color));
  const value = (id: string, text: string | number) => {
    const field = $<HTMLInputElement | HTMLSelectElement>(id);
    if (field !== document.activeElement || field instanceof HTMLSelectElement) field.value = String(text);
  };
  value("#own-color", state.color);
  value("#stock", state.stock);
  $("#own-box").hidden = state.stock !== "own";
  value("#own-w", state.own[0]);
  value("#own-h", state.own[1]);
  const free = !stock().sheet && !isRoll();
  $("#paper-box").hidden = $("#cut-box").hidden = !free;
  $("#skip-box").hidden = isRoll();
  segs.paper.set(state.paper);
  const now = layout();
  $("#fits").textContent = !now ? t("No cabe en esa hoja. Elige una medida más chica.") : isRoll() ? t("Cada etiqueta sale en su propia página, a su medida.") : free ? count(now.perPage, "Cabe {0} en cada hoja.", "Caben {0} en cada hoja.") : t("Sirve para hojas con esta misma medida, aunque sean de otra marca.");
  $("#fits").classList.toggle("danger", !now);
  const copies = $<HTMLSelectElement>("#copies");
  copies.replaceChildren(
    ...Array.from({ length: 10 }, (_, at) => el("option", { value: String(at + 1) }, String(at + 1))),
    !isRoll() && el("option", { value: "fill" }, t("Una hoja completa de cada una")) || "",
    el("optgroup", { label: t("Según una columna") }, ...state.table.head.map((title) => el("option", { value: title }, title))),
  );
  copies.value = state.copies;
  if (!copies.value) copies.value = "1";
  $("#first-box").hidden = !usesNumber(state.design);
  value("#first", state.first);
  value("#skip", state.skip);
  $<HTMLInputElement>("#skip").max = String((now?.perPage ?? 1) - 1);
  value("#gap", state.gap);
  value("#move-x", state.move[0]);
  value("#move-y", state.move[1]);
  cuts(state.cuts);
  const button = $<HTMLButtonElement>("#export");
  if (button.dataset.state) return;
  const made = job();
  const labels = made?.places.filter((index) => index !== null).length ?? 0;
  button.disabled = !ready || !labels;
  $("span", button).textContent = !labels ? t("Descargar PDF") : isRoll() ? count(labels, "Descargar {0} etiqueta", "Descargar {0} etiquetas") : count(Math.ceil(made!.places.length / made!.layout.perPage), "Descargar PDF de {0} hoja", "Descargar PDF de {0} hojas");
}

let waiting = 0;
let forced = false;
function refresh(force = false) {
  forced ||= force;
  waiting ||= requestAnimationFrame(() => {
    waiting = 0;
    const all = forced;
    forced = false;
    drawList(all);
    inspect();
    drawSetup();
    drawStage();
    if (ready) check();
    save();
  });
}
let saving = 0;
let warned = false;
function save() {
  clearTimeout(saving);
  saving = window.setTimeout(() => {
    if (store.write(KEY, state) || warned) return;
    warned = true;
    toast(t("Este trabajo no cabe en la memoria del navegador. Descárgalo antes de cerrar."));
  }, 500);
}

/* ---------- controls ---------- */
const segs = {
  how: bindSeg("how", (value) => { listView = value as typeof listView; refresh(true); }),
  look: bindSeg("look", (value) => { view = value as typeof view; if (view === "sheet") picked = null; refresh(); }),
  paper: bindSeg("paper", (value) => put({ paper: value as PaperName })),
};
const cuts = bindToggle("cuts", (on) => put({ cuts: on }));
const heads = bindToggle("head", (on) => {
  const rows = splitText($<HTMLTextAreaElement>("#text").value);
  if (rows.length) setTable(toTable(rows, on, column), on);
  else put({ head: on });
});
$("#colors").replaceChildren(
  ...COLORS.map(([color, name]) => {
    const button = el("button", { type: "button", class: "sw press", value: color, "aria-label": t(name), title: t(name), onclick: () => useColor(color) });
    button.style.background = color;
    return button;
  }),
  el("label", { class: "sw own" }, el("input", { type: "color", id: "own-color", "aria-label": t("Otro color"), oninput: (event: Event) => useColor((event.target as HTMLInputElement).value, "color") })),
);
fillStocks();

const listen = (id: string, change: (value: number) => void) =>
  $(id).addEventListener("input", (event) => {
    const field = event.target as HTMLInputElement;
    const value = field.valueAsNumber;
    if (Number.isFinite(value) && value >= Number(field.min || -Infinity) && value <= Number(field.max || Infinity)) change(value);
  });
listen("#own-w", (value) => useStock({ own: [value, state.own[1]] }, "own"));
listen("#own-h", (value) => useStock({ own: [state.own[0], value] }, "own"));
listen("#first", (value) => put({ first: Math.round(value) }, "first"));
listen("#skip", (value) => put({ skip: Math.round(value) }, "skip"));
listen("#gap", (value) => put({ gap: value }, "gap"));
listen("#move-x", (value) => put({ move: [value, state.move[1]] }, "move"));
listen("#move-y", (value) => put({ move: [state.move[0], value] }, "move"));
$("#stock").addEventListener("change", (event) => {
  const id = (event.target as HTMLSelectElement).value;
  // The first measure of your own is the one on screen.
  useStock(id === "own" ? { stock: id, own: [Math.round(state.design.w * 10) / 10, Math.round(state.design.h * 10) / 10] } : { stock: id });
});
$("#copies").addEventListener("change", (event) => put({ copies: (event.target as HTMLSelectElement).value }));
$("#sheets").addEventListener("change", (event) => useSheet(Number((event.target as HTMLSelectElement).value)));
$("#rows").addEventListener("click", (event) => {
  const one = (event.target as Element).closest<HTMLElement>("[data-row]");
  if (one) showRow(Number(one.dataset.row));
});
$("#add-row").addEventListener("click", () => {
  const rows = [...state.table.rows, state.table.head.map(() => "")];
  setTable({ ...state.table, rows });
  view = "one";
  showRow(rows.length - 1);
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#row-fields input")?.focus()));
});
$("#row-remove").addEventListener("click", () => {
  setTable({ ...state.table, rows: state.table.rows.filter((_, at) => at !== row) });
  toast(t("Renglón quitado"), { name: t("Deshacer"), run: history.undo });
});
$("#text").addEventListener("input", (event) => {
  const rows = splitText((event.target as HTMLTextAreaElement).value);
  // A first paste decides if it brings titles; after that, the switch does.
  const pasted = (event as InputEvent).inputType === "insertFromPaste";
  // Titles stay titles while they are edited, but a new list written over the old one has its own first line.
  const same = (one?: string[], other?: string[]) => !!one && !!other && one.join("\t") === other.join("\t");
  const kept = !pasted && (state.head ? same(rows[0], state.table.head) || same(rows[1], state.table.rows[0]) : same(rows[0], state.table.rows[0]));
  const head = kept ? state.head : hasHead(rows);
  setTable(rows.length ? toTable(rows, head, column) : { head: state.table.head, rows: [] }, head, "text");
});
$("#prev").addEventListener("click", () => (view === "one" ? showRow(row - 1) : (page--, refresh())));
$("#next").addEventListener("click", () => (view === "one" ? showRow(row + 1) : (page++, refresh())));

/* ---------- new parts ---------- */
function addItem(item: Omit<Item, "id" | "x" | "y"> & Partial<Item>) {
  const id = newId(state.design.items);
  const { w, h } = state.design;
  view = "one";
  picked = id;
  setDesign({ ...state.design, items: [...state.design.items, { x: Math.round((w - item.w) * 50) / 100, y: Math.round((h - item.h) * 50) / 100, ...item, id } as Item] });
}
document.querySelectorAll<HTMLButtonElement>("[data-add-item]").forEach((button) =>
  button.addEventListener("click", () => {
    const { w, h } = state.design;
    const short = Math.min(w, h);
    const found = columnsOf(state.table.head);
    const mark = (at: number | undefined) => `{${state.table.head[at ?? 0]}}`;
    const kind = button.dataset.addItem;
    if (kind === "text") addItem({ kind, w: w * 0.7, h: h * 0.18, text: t("Tu texto"), size: Math.max(7, Math.round(h * 0.25)), bold: false, display: false, upper: false, align: "center", valign: "middle", color: INK } as TextItem);
    else if (kind === "qr") addItem({ kind, w: short * 0.4, h: short * 0.4, text: mark(found.code ?? found.name), color: INK } as Item);
    else if (kind === "bars") addItem({ kind, w: w * 0.7, h: h * 0.22, text: mark(found.code ?? found.name), color: INK } as Item);
    else if (kind === "photo") addItem({ kind, w: short * 0.4, h: short * 0.5, text: mark(found.photo ?? found.name), round: 8 } as Item);
    else addItem({ kind: "box", w: w * 0.4, h: h * 0.3, color: state.color, round: 0 } as Item);
  }),
);
async function addImage(chosen: File) {
  try {
    const whole = await openPhoto(chosen);
    const scale = Math.min(1, 1000 / Math.max(whole.width, whole.height));
    const canvas = el("canvas", { width: Math.max(1, Math.round(whole.width * scale)), height: Math.max(1, Math.round(whole.height * scale)) });
    const pen = canvas.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(whole, 0, 0, canvas.width, canvas.height);
    const ratio = whole.width / whole.height;
    whole.close();
    const png = canvas.toDataURL("image/png");
    // A photo as PNG would fill what the browser lets a page keep.
    const src = png.length > 400_000 && !/png|svg|webp/.test(chosen.type) ? canvas.toDataURL("image/jpeg", 0.86) : png;
    const { w, h } = state.design;
    const tall = Math.min(h * 0.4, (w * 0.5) / ratio);
    addItem({ kind: "image", w: Math.round(tall * ratio * 100) / 100, h: Math.round(tall * 100) / 100, src, fit: "contain" } as Item);
  } catch (error) {
    console.error(error);
    toast(t("No pudimos abrir esa imagen."));
  }
}
$("#image").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  const [chosen] = input.files ?? [];
  input.value = "";
  if (chosen) void addImage(chosen);
});
function usePhotos(files: File[]) {
  addPhotos(files);
  const wants = state.design.items.some((item) => item.kind === "photo");
  if (!wants && !state.touched && badges) useTemplate("photo");
  toast(count(files.length, "{0} foto agregada", "{0} fotos agregadas"));
  refresh();
}
$("#photos").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = "";
  if (files.length) usePhotos(files);
});
$("#file").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  const [chosen] = input.files ?? [];
  input.value = "";
  if (chosen) void openList(chosen);
});
takeFiles((files) => {
  const pictures = files.filter((one) => fileKind(one) === "image");
  const list = files.find((one) => !pictures.includes(one));
  void (async () => {
    if (list) await openList(list);
    // One picture alone is a logo, unless the badge is waiting for photos.
    if (pictures.length === 1 && !state.design.items.some((item) => item.kind === "photo")) await addImage(pictures[0]);
    else if (pictures.length) usePhotos(pictures);
  })();
});
addEventListener("paste", (event) => {
  if (typing(event.target) || event.clipboardData?.files.length) return;
  const text = event.clipboardData?.getData("text/plain") ?? "";
  if (/[\n\t]/.test(text.trim())) pasteList(text);
});

/* ---------- PDF ---------- */
const go = $<HTMLButtonElement>("#export");
go.addEventListener("click", async () => {
  const now = job();
  if (!now || go.dataset.state) return;
  const label = $("span", go);
  go.dataset.state = "run";
  go.dataset.progress = "";
  go.style.setProperty("--done", "0");
  label.textContent = t("Preparando…");
  try {
    const title = badges ? state.event || t("Gafetes") : t("Etiquetas");
    const blob = await makePdf(now, title, LOCALE, (share) => go.style.setProperty("--done", String(share)));
    await saveFile(`${fileName(title, t("etiquetas"))}.pdf`, blob);
    go.dataset.state = "ok";
    label.textContent = t("Listo");
  } catch (error) {
    console.error(error);
    go.dataset.state = "bad";
    label.textContent = t("No se pudo, intenta de nuevo");
  }
  delete go.dataset.progress;
  setTimeout(() => {
    delete go.dataset.state;
    refresh();
  }, 1800);
});

/* ---------- start ---------- */
startWith((what) => {
  const ask = ({ address: ["plain", "5160"], price: ["price", "5163"], qr: ["side", "5163"], roll: ["price", "roll50x25"], card: ["photo", "card"], place: ["centre", "own"] } as Record<string, [TemplateId, string]>)[what];
  if (!ask || !(badges ? BADGES : LABELS).includes(ask[0])) return;
  const { table } = fresh();
  const address = toTable(SAMPLES[LANG].address, true, column);
  const mine = ![table, address].some((sample) => sample.rows.join("\n") === state.table.rows.join("\n"));
  const list = mine ? state.table : what === "address" ? address : table;
  const own: [number, number] = [100, 50];
  const { width, height } = sizeOf(ask[1], own);
  row = 0;
  picked = null;
  put({ table: list, template: ask[0], stock: ask[1], own: ask[1] === "own" ? own : state.own, touched: false, design: template(ask[0], width, height, list.head, state.color, say(state.event)) });
});
new ResizeObserver(() => ready && drawStage()).observe($("#view"));
refresh();
loadStudio().then(
  () => {
    ready = true;
    refresh();
  },
  (error) => {
    console.error(error);
    $("#view").replaceChildren(el("div", { class: "void" }, el("b", {}, t("No se pudo cargar")), el("span", {}, t("Vuelve a abrir la página."))));
  },
);
