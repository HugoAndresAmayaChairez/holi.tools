import { KINDS, kindOf, suggestName, type Data, type Field } from "../../lib/qr/content";
import {
  BALLS,
  BODIES,
  contrast,
  DEFAULT_DESIGN,
  FRAMES,
  hasLogo,
  HEX,
  INKS,
  levelOf,
  LOGOS,
  PAPERS,
  PRESETS,
  readDesign,
  type Design,
  type Fill,
  type FrameKind,
  type Level,
} from "../../lib/qr/design";
import { loadEngine, makePaths, outline, samples, sceneOf, signOf } from "../../lib/qr/engine";
import { exportScene, FORMATS, toBlob, type Format } from "../../lib/qr/export";
import * as library from "../../lib/qr/library";
import { readScene } from "../../lib/qr/reader";
import { toSvg, type Scene } from "../../lib/qr/scene";
import { DRAFT_KEY, FONT_URL, OPEN_KEY } from "../../lib/qr/tabs";
import { fileName, saveFile } from "../../lib/files";
import { $, bindSeg, drawing, el, History, line, store, toast, work } from "../ui";

interface Draft {
  kind: string;
  data: Data;
  design: Design;
  /** Empty until someone writes one; the kind proposes its own. */
  title: string;
}
type Look = { view: "code" | "sign"; format: Format; pixels: number };

const SHOWN = 8;
const stored = store.read<Partial<Draft> & { id?: string }>(DRAFT_KEY);
let draft: Draft = {
  kind: kindOf(stored?.kind ?? "url").id,
  data: stored?.data && typeof stored.data === "object" ? stored.data : { url: "https://holi.tools", sec: "WPA" },
  design: stored?.design ? readDesign(stored.design) : { ...DEFAULT_DESIGN },
  title: typeof stored?.title === "string" ? stored.title : "",
};
/** Library entry being edited, if any. */
let openId = stored?.id ?? "";
const look: Look = { view: "code", format: "png", pixels: 1024, ...store.read<Partial<Look>>("holi.qr.look") };
if (!FORMATS.includes(look.format)) look.format = "png";
let allKinds = KINDS.findIndex((kind) => kind.id === draft.kind) >= SHOWN;
let zoom = 1;

const history = new History(draft, (value) => {
  draft = value;
  build();
  render(true);
});

function put(change: Partial<Draft>, key = "", beat = false) {
  draft = { ...draft, ...change };
  history.put(draft, key);
  render(beat);
}
const style = (change: Partial<Design>, key = "", beat = false) =>
  put({ design: { ...draft.design, ...change } }, key, beat);

const text = () => kindOf(draft.kind).build(draft.data);
const title = () => draft.title.trim() || kindOf(draft.kind).title;
const scene = (): Scene =>
  look.view === "sign" ? signOf(text(), draft.design, title()) : sceneOf(text(), draft.design);

/* ---------- Choices ---------- */

type Choice = { id: string; name: string; art: SVGSVGElement };
function choices(root: string, items: Choice[], pick: (id: string) => void) {
  $(root).replaceChildren(
    ...items.map(({ id, name, art }) =>
      el("button", { type: "button", class: "tile", value: id, title: name, "aria-label": name, onclick: () => pick(id) }, art),
    ),
  );
}
const press = (root: string, value: string) =>
  $(root).querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === value)));

function swatches(root: string, colors: [string, string][], key: "ink" | "ink2" | "paper") {
  const own = el("input", {
    type: "color",
    "aria-label": "Elegir otro color",
    oninput: (event: Event) => style({ [key]: (event.target as HTMLInputElement).value }, key),
  });
  $(root).replaceChildren(
    ...colors.map(([color, name]) => {
      const button = el("button", {
        type: "button",
        class: color ? "sw" : "sw clear",
        value: color,
        title: name,
        "aria-label": name,
        onclick: () => style({ [key]: color }),
      });
      if (color) button.style.background = color;
      return button;
    }),
    el("label", { class: "sw own", title: "Otro color" }, own),
  );
}
function markSwatch(root: string, color: string) {
  press(root, color);
  const own = $<HTMLInputElement>(`${root} input`);
  const known = [...$(root).querySelectorAll("button")].some((button) => button.value === color);
  $(`${root} .own`).dataset.on = String(!known);
  if (HEX.test(color)) own.value = color;
}

function control(field: Field): HTMLElement {
  const update = (event: Event) =>
    put({ data: { ...draft.data, [field.id]: (event.target as HTMLInputElement).value } }, `data-${field.id}`);
  const common = { id: `f-${field.id}`, "data-field": field.id, oninput: update, autocomplete: "off", placeholder: field.hint ?? "" };
  const value = draft.data[field.id] ?? "";
  if (field.type === "area") return el("textarea", { ...common, value });
  if (field.type === "select") {
    const made = el("select", { ...common }, ...(field.options ?? []).map(([id, name]) => el("option", { value: id }, name)));
    made.value = value || field.options?.[0][0] || "";
    return made;
  }
  return el("input", { ...common, type: field.type === "url" ? "text" : field.type ?? "text", inputMode: field.type === "url" ? "url" : "", value });
}

/** Rebuild the parts whose controls change with the kind of content. */
function build() {
  const kind = kindOf(draft.kind);
  $("#kinds").replaceChildren(
    ...(allKinds ? KINDS : KINDS.slice(0, SHOWN)).map((item) =>
      el(
        "button",
        {
          type: "button",
          class: "tile kind",
          value: item.id,
          "aria-pressed": item.id === kind.id,
          onclick: () => {
            put({ kind: item.id }, "", true);
            build();
          },
        },
        line(item.icon),
        item.name,
      ),
    ),
  );
  press("#kinds", kind.id);
  const more = $("#more-kinds");
  more.textContent = allKinds ? "Ver menos" : `Ver los ${KINDS.length} tipos`;
  more.setAttribute("aria-expanded", String(allKinds));
  $("#fields").replaceChildren(
    ...kind.fields.map((field) =>
      el("label", { class: "field" }, field.optional ? `${field.label} (opcional)` : field.label, control(field)),
    ),
  );
}

/* ---------- Review ---------- */

const OK = "M6.5 12.500l3.5 3.5 7-7.5";
const NO = "M12 7v6M12 16.500v.01";
const checks: Record<string, { state: "ok" | "bad" | "wait"; text: string } | null> = {};
function check(id: string, state: "ok" | "bad" | "wait", message: string) {
  checks[id] = { state, text: message };
  $("#checks").replaceChildren(
    ...Object.values(checks).flatMap((item) =>
      item ? [el("div", { class: "check", "data-state": item.state }, line(item.state === "ok" ? OK : NO, 22), el("span", {}, item.text))] : [],
    ),
  );
}

let reading = 0;
let timer = 0;
function verify(expected: string) {
  const turn = ++reading;
  clearTimeout(timer);
  if (!expected) {
    checks.read = null;
    return;
  }
  check("read", "wait", "Leyendo el código como una cámara…");
  timer = window.setTimeout(async () => {
    try {
      const good = await readScene(scene(), expected);
      if (turn !== reading) return;
      check("read", good ? "ok" : "bad", good ? "Lo leímos y dice lo correcto" : "Nuestro lector no pudo leerlo, prueba otra forma o color");
    } catch (error) {
      console.error(error);
      if (turn === reading) check("read", "bad", "No pudimos probar la lectura en este navegador");
    }
  }, 350);
}

/* ---------- Render ---------- */

function render(beat = false) {
  const { design } = draft;
  const kind = kindOf(draft.kind);
  const content = text();
  const fits = !!makePaths(content, design);
  const art = $("#art");
  art.innerHTML = toSvg(scene());
  const picture = art.firstElementChild as SVGSVGElement;
  picture.setAttribute("role", "img");
  picture.setAttribute("aria-label", fits ? `Código QR de tipo ${kind.name}` : "Código QR vacío");
  art.classList.toggle("empty", !fits);
  art.classList.toggle("see", !design.paper && look.view === "code");
  if (beat) {
    art.classList.remove("beat");
    void art.offsetWidth;
    art.classList.add("beat");
  }

  $("#kind-name").textContent = kind.name;
  const name = (list: [string, string][], id: string) => list.find(([key]) => key === id)?.[1] ?? id;
  $("#body-name").textContent = name(BODIES, design.body);
  $("#frame-name").textContent = name(FRAMES, design.frame);
  $("#ball-name").textContent = name(BALLS, design.ball);
  $("#ink-name").textContent = design.ink;
  $("#ink2-name").textContent = design.ink2;
  $("#paper-name").textContent = design.paper || "Transparente";
  $("#logo-name").textContent = design.logo === "file" ? "Tu logo" : (LOGOS.find((logo) => logo.id === design.logo)?.name ?? "");
  press("#bodies", design.body);
  press("#frames", design.frame);
  press("#balls", design.ball);
  press("#logos", design.logo);
  $("#logos .own-logo").setAttribute("aria-pressed", String(design.logo === "file"));
  markSwatch("#inks", design.ink);
  markSwatch("#inks2", design.ink2);
  markSwatch("#papers", design.paper);
  $("#second").hidden = design.fill === "solid";
  $("#presets")
    .querySelectorAll("button")
    .forEach((button, at) => {
      const on = Object.entries(PRESETS[at].design).every(([key, value]) => design[key as keyof Design] === value);
      button.setAttribute("aria-pressed", String(on));
    });
  range("#margin", design.margin, `${design.margin} ${design.margin === 1 ? "módulo" : "módulos"}`);
  range("#logo-size", design.logoSize, `${design.logoSize} %`);
  segs.fill.set(design.fill);
  segs.label.set(design.label);
  segs.level.set(levelOf(design));
  $("#level").classList.toggle("locked", hasLogo(design));
  type("#label-text", design.labelText);
  $<HTMLInputElement>("#label-text").disabled = design.label === "none" || design.label === "border";
  type("#sign-title", draft.title);
  $<HTMLInputElement>("#sign-title").placeholder = kind.title;

  check("content", fits ? "ok" : "bad", fits ? kind.help : content ? "El contenido es demasiado largo para un código" : "Falta el contenido");
  const { ratio, dark } = contrast(design);
  const round = ratio.toLocaleString("es-MX", { maximumFractionDigits: 1 });
  check(
    "contrast",
    dark && ratio >= 4 ? "ok" : "bad",
    !dark ? "El código debe ser más oscuro que el fondo" : ratio >= 4 ? `Contraste alto, ${round} a 1` : `Contraste bajo, ${round} a 1`,
  );
  check("margin", design.margin >= 4 ? "ok" : "bad", design.margin >= 4 ? "Margen suficiente para escanear" : "Usa un margen de 4 o más");
  const words = look.view === "sign" ? title() : design.label === "bottom" || design.label === "top" ? design.labelText : "";
  const { missing } = outline(words);
  if (missing) check("letters", "bad", `Esta letra no se puede dibujar en el marco: ${missing}`);
  else checks.letters = null;
  verify(fits ? content : "");
  exportLabel(fits);
  $("#save").textContent = openId ? "Guardar cambios" : "Guardar";
  $<HTMLButtonElement>("#save").disabled = !fits;
  store.write(DRAFT_KEY, { ...draft, id: openId });
}

/** Put a value in a box without moving the cursor of someone typing in it. */
function type(selector: string, value: string) {
  const input = $<HTMLInputElement>(selector);
  if (input.value !== value) input.value = value;
}
function range(selector: string, value: number, label: string) {
  const input = $<HTMLInputElement>(selector);
  input.value = String(value);
  input.style.setProperty("--p", `${((value - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100}%`);
  $(`${selector}-name`).textContent = label;
}
function exportLabel(fits: boolean) {
  const button = $<HTMLButtonElement>("#export");
  button.disabled = !fits;
  $("#pixels-row").hidden = look.format === "svg" || look.format === "pdf";
  if (!button.dataset.state) {
    $("span", button).textContent = `Exportar ${look.format === "webp" ? "WebP" : look.format.toUpperCase()}`;
  }
}

/* ---------- Actions ---------- */

async function useLogo(file: File | undefined) {
  if (!file) return;
  try {
    const picture = await createImageBitmap(file).catch(async () => {
      // SVG files need an image element before they can be drawn.
      const image = new Image();
      const url = URL.createObjectURL(file);
      image.src = url;
      await image.decode().finally(() => URL.revokeObjectURL(url));
      return image;
    });
    const width = picture.width || 512;
    const height = picture.height || 512;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 384;
    const scale = Math.min(384 / width, 384 / height);
    canvas
      .getContext("2d")
      ?.drawImage(picture, (384 - width * scale) / 2, (384 - height * scale) / 2, width * scale, height * scale);
    const blob = await toBlob(canvas, "image/png");
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    style({ logo: "file", logoFile: url }, "", true);
  } catch {
    toast("No pudimos abrir esa imagen. Prueba con PNG, JPG o SVG.");
  }
}

async function save() {
  const kind = kindOf(draft.kind);
  try {
    const known = openId ? await library.get(openId) : undefined;
    const body = { kind: draft.kind, data: draft.data, design: draft.design };
    const code = known
      ? { ...known, ...body, updated: Date.now() }
      : library.create({ ...body, name: suggestName(kind, draft.data), folder: "" });
    await library.put(code);
    openId = code.id;
    render();
    toast(known ? "Cambios guardados" : `Guardado como «${code.name}»`, {
      name: "Ver mis códigos",
      run: () => $<HTMLAnchorElement>('.tabs a[href*="codigos"]').click(),
    });
  } catch (error) {
    console.error(error);
    toast("Este navegador no permite guardar. Puedes exportar el archivo.");
  }
}

function setZoom(value: number) {
  zoom = Math.min(1.6, Math.max(0.4, Math.round(value * 10) / 10));
  $("#art").style.transform = `scale(${zoom})`;
  $("#zoom").textContent = `${Math.round(zoom * 100)} %`;
}

const segs = {
  view: bindSeg("view", (value) => {
    look.view = value as Look["view"];
    store.write("holi.qr.look", look);
    render(true);
  }),
  tabs: bindSeg("tabs", (value) =>
    document.querySelectorAll<HTMLElement>("[data-tab]").forEach((part) => (part.hidden = part.dataset.tab !== value)),
  ),
  fill: bindSeg("fill", (value) => style({ fill: value as Fill }, "", true)),
  label: bindSeg("label", (value) => style({ label: value as FrameKind }, "", true)),
  level: bindSeg("level", (value) => {
    if (hasLogo(draft.design)) {
      toast("Con logo se usa siempre la resistencia máxima.");
      render();
    } else style({ level: value as Level }, "", true);
  }),
  format: bindSeg("format", (value) => {
    look.format = value as Format;
    store.write("holi.qr.look", look);
    exportLabel(!$<HTMLButtonElement>("#save").disabled);
  }),
};

async function start() {
  await loadEngine(FONT_URL);
  const wanted = sessionStorage.getItem(OPEN_KEY);
  if (wanted !== null) {
    sessionStorage.removeItem(OPEN_KEY);
    const code = wanted ? await library.get(wanted).catch(() => undefined) : undefined;
    openId = code?.id ?? "";
    if (code) {
      draft = { ...draft, kind: code.kind, data: code.data, design: readDesign(code.design) };
    } else draft = { ...draft, data: { sec: "WPA" } };
  } else if (openId && !(await library.get(openId).catch(() => undefined))) openId = "";
  history.reset(draft);
  allKinds ||= KINDS.findIndex((kind) => kind.id === draft.kind) >= SHOWN;

  const ink = "#17151f";
  choices("#bodies", BODIES.map(([id, name]) => ({ id, name, art: drawing("-.2 -.2 4.4 4.4", `<path d="${samples.body(id)}" fill="${ink}"/>`, 32) })), (id) => style({ body: id }, "", true));
  choices("#frames", FRAMES.map(([id, name]) => ({ id, name, art: drawing("-.4 -.4 7.8 7.8", `<path d="${samples.frame(id)}" fill="${ink}" fill-rule="evenodd"/>`, 32) })), (id) => style({ frame: id }, "", true));
  choices("#balls", BALLS.map(([id, name]) => ({ id, name, art: drawing("1.5 1.5 4 4", `<path d="${samples.ball(id)}" fill="${ink}"/>`, 26) })), (id) => style({ ball: id }, "", true));
  choices(
    "#logos",
    LOGOS.map((logo) => ({ id: logo.id, name: logo.name, art: line(logo.d, 28) })),
    (id) => style({ logo: id }, "", true),
  );
  $("#logos").append(
    el(
      "label",
      { class: "tile kind own-logo" },
      "Subir",
      el("input", {
        type: "file",
        accept: "image/*",
        "aria-label": "Subir un logo",
        onchange: (event: Event) => {
          const input = event.target as HTMLInputElement;
          void useLogo(input.files?.[0]);
          input.value = "";
        },
      }),
    ),
  );
  $("#presets").replaceChildren(
    ...PRESETS.map((preset, at) => {
      const design = { ...DEFAULT_DESIGN, ...preset.design, label: "none" as const, margin: 1 };
      const button = el("button", {
        type: "button",
        class: "tile",
        title: preset.name,
        "aria-label": `Plantilla ${preset.name}`,
        onclick: () => style(preset.design, "", true),
      });
      button.innerHTML = toSvg(sceneOf("holi", design), `plantilla${at}`, 38);
      button.style.background = design.paper;
      return button;
    }),
  );
  swatches("#inks", INKS, "ink");
  swatches("#inks2", INKS, "ink2");
  swatches("#papers", PAPERS, "paper");

  $("#margin").addEventListener("input", (event) => style({ margin: Number((event.target as HTMLInputElement).value) }, "margin"));
  $("#logo-size").addEventListener("input", (event) => style({ logoSize: Number((event.target as HTMLInputElement).value) }, "logo-size"));
  $("#label-text").addEventListener("input", (event) => style({ labelText: (event.target as HTMLInputElement).value }, "label-text"));
  $("#sign-title").addEventListener("input", (event) => put({ title: (event.target as HTMLInputElement).value }, "title"));
  $("#more-kinds").addEventListener("click", () => {
    allKinds = !allKinds;
    build();
  });
  $("#less").addEventListener("click", () => setZoom(zoom - 0.1));
  $("#more").addEventListener("click", () => setZoom(zoom + 0.1));
  $("#zoom").addEventListener("click", () => setZoom(1));
  const pixels = $<HTMLSelectElement>("#pixels");
  pixels.value = String(look.pixels);
  if (!pixels.value) pixels.value = "1024";
  pixels.addEventListener("change", () => {
    look.pixels = Number(pixels.value);
    store.write("holi.qr.look", look);
  });
  $("#save").addEventListener("click", () => void save());
  const button = $<HTMLButtonElement>("#export");
  button.addEventListener("click", () => {
    const name = fileName(suggestName(kindOf(draft.kind), draft.data));
    void work(button, "Listo", async () =>
      saveFile(`${name}.${look.format}`, await exportScene(scene(), look.format, Number(pixels.value), name)),
    );
  });
  button.addEventListener("settled", () => exportLabel(!button.disabled));
  segs.view.set(look.view);
  segs.format.set(look.format);
  build();
  render(true);
}

start().catch((error) => {
  console.error(error);
  $("#art").replaceChildren(
    el("div", { class: "void" }, el("b", {}, "No se pudo cargar el creador"), el("span", {}, "Revisa tu conexión y vuelve a abrir la página.")),
  );
});
