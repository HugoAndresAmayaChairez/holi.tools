import { count, LOCALE, t } from "../../lib/i18n";
import { readTarget } from "@holi/qr-live";
import { isWeb, KINDS, kindOf, suggestName, type Data, type Field } from "../../lib/qr/content";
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
import type { Saved } from "../../lib/qr/library";
import { changeLink, createLink, explain, isKept, isPassing, linkOf } from "../../lib/qr/live";
import { readScene } from "../../lib/qr/reader";
import { toSvg, type Scene } from "../../lib/qr/scene";
import { DRAFT_KEY, FONT_URL, LIVE_KEY, OPEN_KEY } from "../../lib/qr/tabs";
import { fileName, saveFile } from "../../lib/files";
import { ACCOUNT_PREVIEW, LIVE } from "../../lib/site";
import { startWith } from "../start";
import { $, bindSeg, drawing, el, History, line, store, toast, work } from "../ui";
import { openKey } from "./key";

interface Draft {
  kind: string;
  data: Data;
  design: Design;
  /** Empty until someone writes one; the kind proposes its own. */
  title: string;
  /** Goes through a link of ours, so its content can change after printing. */
  live: boolean;
}
type Look = { view: "code" | "sign"; format: Format; pixels: number };

const SHOWN = 8;
const stored = store.read<Partial<Draft> & { id?: string; base?: string; styled?: boolean }>(DRAFT_KEY);
let draft: Draft = {
  kind: kindOf(stored?.kind ?? "url").id,
  data: stored?.data && typeof stored.data === "object" ? stored.data : { url: "https://holi.tools", sec: "WPA" },
  design: stored?.design ? readDesign(stored.design) : { ...DEFAULT_DESIGN },
  title: typeof stored?.title === "string" ? stored.title : "",
  live: LIVE && stored?.live === true,
};
/** Library entry being edited, if any. */
let opened: Saved | undefined;
/** Its content when it was opened, and whether its design was touched since: what nobody changed here must not undo a change made elsewhere. */
let base = "";
let styled = false;
const look: Look = { view: "code", format: "png", pixels: 1024, ...store.read<Partial<Look>>("holi.qr.look") };
if (!FORMATS.includes(look.format)) look.format = "png";
let allKinds = KINDS.findIndex((kind) => kind.id === draft.kind) >= SHOWN;
let zoom = 1;
/** True once the engine can draw. Before that only the controls respond. */
let drawable = false;

const history = new History(draft, (value) => {
  if (value.design !== draft.design) styled = true;
  draft = value;
  build();
  render(true);
});

function put(change: Partial<Draft>, key = "", beat = false) {
  draft = { ...draft, ...change };
  history.put(draft, key);
  render(beat);
}
const style = (change: Partial<Design>, key = "", beat = false) => {
  styled = true;
  put({ design: { ...draft.design, ...change } }, key, beat);
};

/** What people reach in the end. */
const content = () => kindOf(draft.kind).build(draft.data);
const isLive = () => !!opened?.live || (draft.live && isWeb(kindOf(draft.kind)));
/** What the drawing says. */
const text = () => (isLive() ? linkOf(opened?.live?.id ?? "") : content());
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
    "aria-label": t("Elegir otro color"),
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
    el("label", { class: "sw own", title: t("Otro color") }, own),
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
  const page = opened?.live?.page;
  $("#page-of").hidden = !page;
  for (const part of ["#kinds-of", "#fields", "#mode-of"]) document.querySelector<HTMLElement>(part)?.toggleAttribute("hidden", !!page);
  $("#page-name").textContent = page ? t("Este código abre tu página «{0}».", page.title) : "";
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
  more.textContent = allKinds ? t("Ver menos") : t("Ver los {0} tipos", KINDS.length);
  more.setAttribute("aria-expanded", String(allKinds));
  $("#fields").replaceChildren(
    ...kind.fields.map((field) =>
      el("label", { class: "field" }, field.optional ? t("{0} (opcional)", field.label) : field.label, control(field)),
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
  check("read", "wait", t("Leyendo el código como una cámara…"));
  timer = window.setTimeout(async () => {
    try {
      const good = await readScene(scene(), expected);
      if (turn !== reading) return;
      check("read", good ? "ok" : "bad", good ? t("Lo leímos y dice lo correcto") : t("Nuestro lector no pudo leerlo, prueba otra forma o color"));
    } catch (error) {
      console.error(error);
      if (turn === reading) check("read", "bad", t("No pudimos probar la lectura en este navegador"));
    }
  }, 350);
}

/* ---------- Render ---------- */

function render(beat = false) {
  if (!drawable) return;
  const { design } = draft;
  const kind = kindOf(draft.kind);
  const live = isLive();
  const code = text();
  const goal = content();
  const ready = live ? !!opened?.live?.page || !!readTarget(goal) : !!goal;
  const fits = ready && !!makePaths(code, design);
  const art = $("#art");
  art.innerHTML = toSvg(scene());
  const picture = art.firstElementChild as SVGSVGElement;
  picture.setAttribute("role", "img");
  picture.setAttribute("aria-label", fits ? t("Código QR de tipo {0}", kind.name) : t("Código QR vacío"));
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
  $("#paper-name").textContent = design.paper || t("Transparente");
  $("#logo-name").textContent = design.logo === "file" ? t("Tu logo") : (LOGOS.find((logo) => logo.id === design.logo)?.name ?? "");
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
  range("#margin", design.margin, count(design.margin, "{0} módulo", "{0} módulos"));
  range("#logo-size", design.logoSize, t("{0} %", design.logoSize));
  segs.fill.set(design.fill);
  segs.label.set(design.label);
  segs.level.set(levelOf(design));
  $("#level").classList.toggle("locked", hasLogo(design));
  type("#label-text", design.labelText);
  $<HTMLInputElement>("#label-text").disabled = design.label === "none" || design.label === "border";
  type("#sign-title", draft.title);
  $<HTMLInputElement>("#sign-title").placeholder = kind.title;

  const lacks = !goal ? t("Falta el contenido") : live ? t("Escribe una dirección web completa, como https://ejemplo.com") : t("El contenido es demasiado largo para un código");
  check("content", fits ? "ok" : "bad", fits ? (opened?.live?.page ? t("Al escanearlo se abre tu página.") : kind.help) : lacks);
  if (LIVE) mode(live);
  $("#unsaved").hidden = !live || !fits || !!opened?.live;
  const { ratio, dark } = contrast(design);
  const round = ratio.toLocaleString(LOCALE, { maximumFractionDigits: 1 });
  check(
    "contrast",
    dark && ratio >= 4 ? "ok" : "bad",
    !dark ? t("El código debe ser más oscuro que el fondo") : ratio >= 4 ? t("Contraste alto, {0} a 1", round) : t("Contraste bajo, {0} a 1", round),
  );
  check("margin", design.margin >= 4 ? "ok" : "bad", design.margin >= 4 ? t("Margen suficiente para escanear") : t("Usa un margen de 4 o más"));
  const words = look.view === "sign" ? title() : design.label === "bottom" || design.label === "top" ? design.labelText : "";
  const { missing } = outline(words);
  if (missing) check("letters", "bad", t("Esta letra no se puede dibujar en el marco: {0}", missing));
  else checks.letters = null;
  verify(fits ? code : "");
  exportLabel(fits);
  $("#save").textContent = opened ? t("Guardar cambios") : t("Guardar");
  $<HTMLButtonElement>("#save").disabled = !fits;
  store.write(DRAFT_KEY, { ...draft, id: opened?.id ?? "", base, styled });
}

/** Say what kind of code it is and what that means for whoever prints it. */
function mode(live: boolean) {
  segs.mode?.set(live ? "live" : "fixed");
  $("#mode-note").textContent = opened?.live
    ? t("Cambia el contenido y guarda. El código impreso no cambia.")
    : live
      ? t("Podrás cambiar a dónde lleva después de imprimirlo y ver cuántas veces se abre. Necesita que Holi esté en línea.")
      : isWeb(kindOf(draft.kind))
        ? t("El contenido va dentro del código. Funciona siempre, aunque Holi no exista, y no se puede cambiar.")
        : draft.kind === "vcard"
          ? t("El contacto va dentro del código. Si lo quieres editar después, haz una tarjeta en Páginas.")
          : t("Este tipo va dentro del código, así que siempre es fijo.");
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
    $("span", button).textContent = t("Exportar {0}", look.format === "webp" ? "WebP" : look.format.toUpperCase());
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
    toast(t("No pudimos abrir esa imagen. Prueba con PNG, JPG o SVG."));
  }
}

/** Keep the code, here and on the server when it can be edited. Throws when it could not. */
async function keep(): Promise<{ code: Saved; known: boolean }> {
  const sent = draft;
  const known = opened && (await library.latest(opened));
  const edited = !known || library.contentKey(sent) !== base;
  const body = {
    ...(edited ? { kind: sent.kind, data: sent.data } : { kind: known.kind, data: known.data }),
    design: !known || styled ? sent.design : readDesign(known.design),
  };
  let code: Saved = known
    ? { ...known, ...body, updated: Date.now() }
    : library.create({ ...body, name: suggestName(kindOf(sent.kind), sent.data), folder: "" });
  if (known?.live && !edited && !styled && known.live.state !== "blocked") code = known;
  else if (isLive()) {
    const change = { look: library.lookOf(code), ...(edited && !known?.live?.page && { target: kindOf(sent.kind).build(sent.data) }) };
    code = library.fromLink(known?.live ? await changeLink(known.live.id, change) : await createLink(change), code);
  }
  // A fixed code only exists if this browser keeps it. An editable one already has its address, so it stays on screen either way.
  if (!code.live) await library.put(code);
  opened = code;
  base = library.contentKey(code);
  if (draft.design === sent.design) styled = false;
  if (draft === sent && !edited && (library.contentKey(draft) !== base || JSON.stringify(draft.design) !== JSON.stringify(readDesign(code.design)))) {
    // It changed somewhere else: show it as it is.
    draft = { ...draft, kind: code.kind, data: code.data, design: readDesign(code.design) };
    history.reset(draft);
    build();
  }
  render();
  if (code.live) await library.put(code);
  return { code, known: !!known };
}

let saving = false;
async function save() {
  if (saving) return;
  saving = true;
  const live = isLive();
  try {
    const { code, known } = await keep();
    if (live && !isKept()) {
      toast(t("Guardado como «{0}»", code.name));
      return openKey(true);
    }
    toast(known ? t("Cambios guardados") : t("Guardado como «{0}»", code.name), {
      name: t("Ver mis códigos"),
      run: () => $<HTMLAnchorElement>('.tabs [data-page="codes"]').click(),
    });
  } catch (error) {
    console.error(error);
    toast(live ? explain(error) : t("Este navegador no permite guardar. Puedes exportar el archivo."));
  } finally {
    saving = false;
  }
}

function setZoom(value: number) {
  zoom = Math.min(1.6, Math.max(0.4, Math.round(value * 10) / 10));
  $("#art").style.transform = `scale(${zoom})`;
  $("#zoom").textContent = t("{0} %", Math.round(zoom * 100));
}

const segs = {
  mode: LIVE
    ? bindSeg("mode", (value) => {
        if (opened?.live) toast(t("Este código ya es editable. Para tener uno fijo, crea otro."));
        else if (!isWeb(kindOf(draft.kind))) render();
        else put({ live: value === "live" }, "", true);
        render();
      })
    : null,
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
      toast(t("Con logo se usa siempre la resistencia máxima."));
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
  build();
  await loadEngine(FONT_URL);
  const wanted = sessionStorage.getItem(OPEN_KEY);
  const fetchCode = (id: string) => library.get(id).catch(() => undefined);
  if (wanted !== null) {
    sessionStorage.removeItem(OPEN_KEY);
    opened = wanted ? await fetchCode(wanted) : undefined;
    if (opened) {
      draft = { ...draft, kind: opened.kind, data: opened.data, design: readDesign(opened.design), live: !!opened.live };
      base = library.contentKey(opened);
    } else draft = { ...draft, data: { sec: "WPA" } };
    if (!opened && LIVE && sessionStorage.getItem(LIVE_KEY)) draft = { ...draft, kind: "url", live: true };
    sessionStorage.removeItem(LIVE_KEY);
  } else if (stored?.id) {
    opened = await fetchCode(stored.id);
    if (opened) {
      // Drafts of the first version do not say what they started from: an editable code is safer in the library.
      const edited = stored.base === undefined ? !opened.live : library.contentKey(draft) !== stored.base;
      styled = stored.styled ?? !opened.live;
      if (!edited) draft = { ...draft, kind: opened.kind, data: opened.data };
      if (!styled) draft = { ...draft, design: readDesign(opened.design) };
      base = edited ? (stored.base ?? "") : library.contentKey(opened);
    }
  }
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
      t("Subir"),
      el("input", {
        type: "file",
        accept: "image/*",
        "aria-label": t("Subir un logo"),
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
        "aria-label": t("Plantilla {0}", preset.name),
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
  $("#edit-page").addEventListener("click", () => sessionStorage.setItem(OPEN_KEY, opened?.id ?? ""));
  const button = $<HTMLButtonElement>("#export");
  button.addEventListener("click", () => {
    const name = fileName(suggestName(kindOf(draft.kind), draft.data));
    const live = isLive();
    void work(button, t("Listo"), async () => {
      if (live) {
        // Nobody should print an address that does not exist yet.
        await keep().catch((error) => {
          toast(explain(error));
          // Without a connection it can still be drawn, unless it would not lead to what the screen says.
          if (!opened?.live || !isPassing(error) || library.contentKey(draft) !== base) throw error;
        });
      }
      await saveFile(`${name}.${look.format}`, await exportScene(scene(), look.format, Number(pixels.value), name));
      if (live && !isKept()) openKey(true);
    });
  });
  button.addEventListener("settled", () => exportLabel(!button.disabled));
  segs.view.set(look.view);
  segs.format.set(look.format);
  drawable = true;
  build();
  render(true);
  startWith((what) => {
    // An assistant can send the content too: #url=https://…
    const [, kind, value] = /^(\w+)(?:=(.*))?$/s.exec(what) ?? [];
    if (!KINDS.some((item) => item.id === kind)) return;
    const data: Data = { sec: "WPA", ...(value && { [kindOf(kind).fields[0].id]: value }) };
    if (opened) {
      // A new code, so the saved one stays as it was.
      opened = undefined;
      draft = { ...draft, kind, data, live: false };
      history.reset(draft);
    } else put({ kind, ...(value && { data, live: false }) }, "", true);
    allKinds ||= KINDS.findIndex((item) => item.id === kind) >= SHOWN;
    build();
    render(true);
  });
}

start().catch((error) => {
  console.error(error);
  $("#art").replaceChildren(
    el("div", { class: "void" }, el("b", {}, t("No se pudo cargar el creador")), el("span", {}, t("Revisa tu conexión y vuelve a abrir la página."))),
  );
});
if (ACCOUNT_PREVIEW) void import("./account");
