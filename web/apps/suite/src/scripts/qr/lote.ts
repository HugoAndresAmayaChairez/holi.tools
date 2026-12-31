import { count, HERE, t } from "../../lib/i18n";
import { grid, PAPER, parseRows, type PaperName, type Row } from "../../lib/qr/batch";
import { DEFAULT_DESIGN, PRESETS, readDesign, type Design } from "../../lib/qr/design";
import { loadEngine, makePaths, outline, sceneOf } from "../../lib/qr/engine";
import { exportScene } from "../../lib/qr/export";
import type { Sheet } from "../../lib/qr/pdf";
import { toSvg, type Scene, type Shape } from "../../lib/qr/scene";
import { DRAFT_KEY, FONT_URL } from "../../lib/qr/tabs";
import { fileName, saveFile } from "../../lib/files";
import { ACCOUNT_PREVIEW } from "../../lib/site";
import { $, bindSeg, bindToggle, el, History, store, work } from "../ui";

interface State {
  text: string;
  style: string;
  paper: PaperName;
  columns: number;
  names: boolean;
  cuts: boolean;
  out: "pdf" | "svg" | "png";
}
const KEY = "holi.qr.batch";
const example = Array.from({ length: 12 }, (_, at) => t("Mesa {0}, https://ejemplo.com/mesa/{0}", at + 1)).join("\n");
const saved = store.read<Partial<State>>(KEY) ?? {};
let state: State = {
  text: typeof saved.text === "string" ? saved.text : example,
  style: typeof saved.style === "string" ? saved.style : "classic",
  paper: (saved.paper ?? HERE.paper) === "a4" ? "a4" : "carta",
  columns: [2, 3, 4, 5, 6].includes(saved.columns as number) ? (saved.columns as number) : 3,
  names: saved.names !== false,
  cuts: saved.cuts !== false,
  out: saved.out === "svg" || saved.out === "png" ? saved.out : "pdf",
};
let page = 0;

/** The look of the code being edited in the first tab, offered as one more style. */
const mine = store.read<{ design?: unknown }>(DRAFT_KEY)?.design;
const styles: { id: string; name: string; design: Design }[] = [
  ...(mine ? [{ id: "mine", name: t("Tu diseño"), design: readDesign(mine) }] : []),
  ...PRESETS.map((preset) => ({ id: preset.id, name: preset.name, design: { ...DEFAULT_DESIGN, ...preset.design } })),
].map((item) => ({ ...item, design: { ...item.design, label: "none" as const } }));
const design = () => (styles.find((item) => item.id === state.style) ?? styles.find((item) => item.id === "classic")!).design;

const history = new History(state, (value) => {
  state = value;
  render();
});
let waiting = 0;
function put(change: Partial<State>, key = "") {
  state = { ...state, ...change };
  history.put(state, key);
  // Inserting many lines can fire one event per line: draw once per frame.
  waiting ||= requestAnimationFrame(() => {
    waiting = 0;
    render();
  });
}

let source = "";
let parsed: { rows: Row[]; left: number } = { rows: [], left: 0 };
const list = () => {
  if (source !== state.text || !parsed.rows.length) {
    source = state.text;
    parsed = parseRows(source);
  }
  return parsed;
};

const drawn = new Map<string, Scene>();
let drawnFor: Design | null = null;
function codeOf(text: string): Scene {
  const look = design();
  if (look !== drawnFor) {
    drawn.clear();
    drawnFor = look;
  }
  const known = drawn.get(text);
  if (known) return known;
  const made = sceneOf(text, look);
  drawn.set(text, made);
  return made;
}

/** A name in up to two lines, cut with an ellipsis when it still does not fit. */
function nameShapes(name: string, width: number, size: number): Shape[] {
  const fit = (text: string) => {
    let cut = text;
    while (cut.length > 1 && outline(cut).width * size > width) cut = `${cut.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
    return cut;
  };
  const line = outline(fit(name));
  return [{ d: line.d, x: (width - line.width * size) / 2, y: size * 0.8, k: size, paint: "#17151f" }];
}

/** Every label of one page, in points from the top-left corner. */
function sheet(at: number): Sheet {
  const { rows } = list();
  const made = grid(state.paper, state.columns, state.names);
  const { width, height } = made.cell;
  const part = rows.slice(at * made.perPage, (at + 1) * made.perPage);
  const items: Sheet["items"] = [];
  part.forEach((row, index) => {
    const x = made.origin.x + (index % made.columns) * width;
    const y = made.origin.y + Math.floor(index / made.columns) * height;
    const side = width * 0.86;
    const code = codeOf(row.text);
    items.push({ scene: code, x: x + (width - side) / 2, y: y + width * 0.07, width: side });
    if (!state.names) return;
    const size = Math.min(13, width * 0.085);
    const scene: Scene = { width: side, height: size * 1.2, shapes: nameShapes(row.name, side, size) };
    items.push({ scene, x: x + (width - side) / 2, y: y + width * 0.97, width: side });
  });
  const cuts: Sheet["cuts"] = [];
  if (state.cuts && part.length) {
    const used = Math.ceil(part.length / made.columns);
    const right = made.origin.x + width * made.columns;
    const bottom = made.origin.y + height * used;
    for (let row = 0; row <= used; row++) cuts.push([made.origin.x, made.origin.y + row * height, right, made.origin.y + row * height]);
    for (let column = 0; column <= made.columns; column++) cuts.push([made.origin.x + column * width, made.origin.y, made.origin.x + column * width, bottom]);
  }
  return { items, cuts };
}

function render() {
  const { rows, left } = list();
  const made = grid(state.paper, state.columns, state.names);
  const pages = Math.max(1, Math.ceil(rows.length / made.perPage));
  page = Math.min(page, pages - 1);
  const [width, height] = PAPER[state.paper];
  const look = design();
  const now = sheet(page);
  const inner = now.items
    .map((item, at) => {
      const svg = toSvg(item.scene, `hoja${at}`);
      const tall = (item.width * item.scene.height) / item.scene.width;
      return svg.replace("<svg ", `<svg x="${item.x}" y="${item.y}" width="${item.width}" height="${tall}" `);
    })
    .join("");
  const cuts = now.cuts.map(([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`).join("");
  $("#sheet").innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${t("Hoja {0} de {1}", page + 1, pages)}"><path d="${cuts}" stroke="#b9b5c8" stroke-width="0.7" stroke-dasharray="3 3" fill="none"/>${inner}</svg>`;

  const text = $<HTMLTextAreaElement>("#list");
  if (text.value !== state.text) text.value = state.text;
  $("#count").textContent = count(rows.length, "{0} código", "{0} códigos");
  const long = rows.filter((row) => !makePaths(row.text, look));
  const problem = $("#problem");
  problem.hidden = !left && !long.length;
  problem.textContent = long.length
    ? t(long.length > 1 ? "«{0}» es demasiado largo para un código, y {1} más." : "«{0}» es demasiado largo para un código.", long[0].name.slice(0, 40), long.length - 1)
    : t("Se usan los primeros 1,000. Quedaron fuera {0}.", left);
  $("#pager").hidden = pages < 2;
  $("#page").textContent = t("Hoja {0} de {1}", page + 1, pages);
  $<HTMLButtonElement>("#prev").disabled = page === 0;
  $<HTMLButtonElement>("#next").disabled = page === pages - 1;
  const at = styles.findIndex((item) => item.design === look);
  $("#styles").querySelectorAll("button").forEach((button, index) => button.setAttribute("aria-pressed", String(index === at)));
  $("#style-name").textContent = styles[at].id === "mine" ? t("Tu diseño de la pestaña Crear") : styles[at].name;
  segs.paper.set(state.paper);
  segs.columns.set(String(state.columns));
  segs.out.set(state.out);
  names(state.names);
  cutLines(state.cuts);
  const button = $<HTMLButtonElement>("#export");
  button.disabled = !rows.length || long.length > 0;
  if (!button.dataset.state) {
    $("span", button).textContent =
      state.out === "pdf" ? count(pages, "Exportar {0} hoja", "Exportar {0} hojas") : count(rows.length, "Exportar {0} archivo", "Exportar {0} archivos");
  }
  store.write(KEY, state);
}

async function exportAll() {
  const { rows } = list();
  if (state.out === "pdf") {
    const { sheetsPdf } = await import("../../lib/qr/pdf");
    const pages = Math.ceil(rows.length / grid(state.paper, state.columns, state.names).perPage);
    const sheets = Array.from({ length: pages }, (_, at) => sheet(at));
    const [width, height] = PAPER[state.paper];
    await saveFile(`${t("etiquetas-qr")}.pdf`, await sheetsPdf([width, height], sheets, t("Etiquetas QR")));
    return;
  }
  const { zipSync } = await import("fflate");
  const files: Record<string, Uint8Array> = {};
  const digits = String(rows.length).length;
  for (const [at, row] of rows.entries()) {
    const blob = await exportScene(codeOf(row.text), state.out, 1024, row.name);
    files[`${String(at + 1).padStart(digits, "0")}-${fileName(row.name)}.${state.out}`] = new Uint8Array(await blob.arrayBuffer());
  }
  const zip = zipSync(files, { level: state.out === "png" ? 0 : 6 });
  await saveFile(`${t("codigos-qr")}.zip`, new Blob([zip as BlobPart], { type: "application/zip" }));
}

const segs = {
  paper: bindSeg("paper", (value) => put({ paper: value as PaperName })),
  columns: bindSeg("columns", (value) => put({ columns: Number(value) })),
  out: bindSeg("out", (value) => put({ out: value as State["out"] })),
};
const names = bindToggle("names", (on) => put({ names: on }));
const cutLines = bindToggle("cuts", (on) => put({ cuts: on }));

loadEngine(FONT_URL)
  .then(() => {
    $("#styles").replaceChildren(
      ...styles.map((item, at) => {
        const button = el("button", { type: "button", class: "tile", title: item.name, "aria-label": item.name, onclick: () => put({ style: item.id }) });
        button.innerHTML = toSvg(sceneOf("holi", { ...item.design, margin: 1 }), `estilo${at}`, 38);
        button.style.background = item.design.paper || "#fff";
        return button;
      }),
    );
    $("#list").addEventListener("input", (event) => put({ text: (event.target as HTMLTextAreaElement).value }, "text"));
    $("#file").addEventListener("change", async (event) => {
      const input = event.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      const bytes = await file.arrayBuffer();
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        // Excel on Windows still saves CSV in this encoding.
        text = new TextDecoder("windows-1252").decode(bytes);
      }
      page = 0;
      put({ text });
    });
    $("#prev").addEventListener("click", () => { page--; render(); });
    $("#next").addEventListener("click", () => { page++; render(); });
    const button = $<HTMLButtonElement>("#export");
    button.addEventListener("click", () => void work(button, t("Listo"), exportAll));
    button.addEventListener("settled", render);
    render();
  })
  .catch((error) => {
    console.error(error);
    $("#sheet").replaceChildren(el("div", { class: "void" }, el("b", {}, t("No se pudo cargar")), el("span", {}, t("Vuelve a abrir la página."))));
  });
if (ACCOUNT_PREVIEW) void import("./account");
