import { count, t, type Text } from "../../lib/i18n";
import { bytes } from "../../lib/image/plan";
import { makePdf, PdfTrouble, type Made } from "../../lib/pdf/engine";
import { COVER } from "../../lib/pdf/ink";
import { cleanName, groupsOf, outputNames, type Item, type Level, type PaperName, type Split } from "../../lib/pdf/plan";
import { thumbOf, type Viewable } from "../../lib/pdf/view";
import { $, bindSeg, el, line, toast, work } from "../ui";
import { saveAll, takeFiles } from "../files";
import { chooseAll, chooseDoc, chooseNone, chooseText, doublePicked, drawGrid, openAlone, pickedText, removePicked, reverse, turnPicked, weave } from "./grid";
import { bankDoc, drawBank, forgetReadings, showDoc } from "./bank";
import { drawCovers } from "./covers";
import { picturesOf, wordOf } from "./outputs";
import { lookOf, prepare, type Kind } from "./prepare";
import { drawReader, pending, readAll, reading } from "./reader";
import { readingOf, sweepReadings } from "./readings";
import { drawStamps, startNumbers, startWater } from "./stamps";
import { drawSheet, setZoom, showInstead, step } from "./sheet";
import { drawSigner } from "./signer";
import { add, app, busy, changed, docs, lone, onChange, picked, put, removeDoc, set, setPaper, unlock, used, viewOf, type Doc, type Mode } from "./state";

/* ---------- sections ---------- */
const root = $(".app");
const tabs = [...document.querySelectorAll<HTMLAnchorElement>(".tabs a[data-mode]")];
function go(mode: Mode) {
  app.mode = mode;
  app.alone = lone();
  if (!app.at) app.at = app.state.items[0]?.id ?? "";
  // Coming here says what is wanted, so the tool starts with a good setting.
  const { settings, items } = app.state;
  if (items.length || touched) {
    if (mode === "compress" && settings.level === "none") set({ level: "medium" });
    if (mode === "split" && settings.split === "one") set({ split: "cuts" });
    if (mode === "number") startNumbers();
    if (mode === "water") startWater();
  }
  changed();
}
let touched = false;
const rest = $("#rest");
const restList = $("#rest-list");
function openRest(on: boolean) {
  const { left, bottom } = rest.getBoundingClientRect();
  restList.hidden = !on;
  restList.style.top = `${bottom + 4}px`;
  restList.style.left = `${Math.max(12, Math.min(left, innerWidth - restList.offsetWidth - 12))}px`;
  rest.setAttribute("aria-expanded", String(on));
}
rest.addEventListener("click", () => openRest(restList.hidden));
document.addEventListener("pointerdown", (event) => {
  if (!restList.hidden && !(event.target as Element).closest("#rest, #rest-list")) openRest(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || restList.hidden) return;
  openRest(false);
  rest.focus();
});
tabs.forEach((tab) =>
  tab.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Same page underneath: changing section keeps the open files.
    event.preventDefault();
    openRest(false);
    history.replaceState(null, "", tab.href);
    document.title = tab.dataset.title ?? document.title;
    go(tab.dataset.mode as Mode);
  }),
);

/* ---------- making the files ---------- */
interface Result {
  sign: string;
  made: Made[];
  groups: Item[][];
}
let result: Result | null = null;
interface Running {
  sign: string;
  share: number;
  work?: Promise<Result>;
}
let running: Running | null = null;
let failed = "";

const signOf = (groups: Item[][], kind: Kind = "pdf") => JSON.stringify(lookOf(groups, kind));
const allGroups = () => groupsOf(app.state.items, app.state.settings);

async function make(groups: Item[][], kind: Kind = "pdf"): Promise<Result> {
  const sign = signOf(groups, kind);
  if (result?.sign === sign) return result;
  if (running?.sign === sign && running.work) return running.work;
  const own: Running = { sign, share: 0 };
  running = own;
  const tell = (from: number, to: number) => (share: number) => {
    own.share = from + (to - from) * share;
    changed();
  };
  own.work = prepare(groups, kind, () => running === own, tell(0, 0.3)).then((job) => makePdf(job, tell(0.3, 1))).then((made) => ({ sign, made, groups })).finally(() => {
    if (running === own) running = null;
    changed();
  });
  return own.work;
}

/** With compression on, the new weight is worked out as soon as things rest. */
let resting = 0;
let queued = "";
/** A download in progress is never interrupted by the work done ahead. */
let saving = 0;
function ahead() {
  const { items, settings } = app.state;
  const groups = allGroups();
  const sign = items.length && !busy() && settings.level !== "none" ? signOf(groups) : "";
  if (sign === queued) return;
  queued = sign;
  clearTimeout(resting);
  if (!sign || result?.sign === sign) return;
  resting = window.setTimeout(async () => {
    if (saving) {
      queued = "";
      return ahead();
    }
    try {
      const made = await make(groups);
      if (signOf(allGroups()) === sign) result = made;
    } catch (error) {
      if (error instanceof PdfTrouble && error.why === "stale") {
        if (queued === sign) queued = "";
        return changed();
      }
      console.error(error);
      failed = sign;
    }
    changed();
  }, 500);
}

const nameBox = $<HTMLInputElement>("#name");
function defaultName(): string {
  const names = [...new Set(app.state.items.map((item) => item.source))].map((id) => docs.get(id)?.name.replace(/\.[^.]+$/, "") ?? "");
  return names.length > 1 ? t("documento unido") : cleanName(names[0] ?? "", t("documento"));
}
async function save(groups: Item[][], base: string) {
  saving++;
  const { made, sign } = await make(groups).finally(() => saving--);
  if (sign === signOf(allGroups())) result = { made, sign, groups };
  const names = outputNames(base, made.length);
  await saveAll(made.map(({ blob }, at) => ({ name: names[at], blob })), `${base}.zip`);
}
/** Pages as pictures, or as a Word file. */
let share = -1;
const tell = (now: number) => {
  share = now;
  changed();
};
async function saveOther(items: Item[], base: string) {
  const word = app.mode === "word";
  const { picture } = app.state.settings;
  if (word && !(await readAll(items))) throw new Error("stopped");
  // Reading can turn a page that was on its side.
  items = items.map((item) => app.state.items.find(({ id }) => id === item.id) ?? item);
  saving++;
  try {
    tell(0);
    const [{ blob }] = (await make([items], word ? "bare" : "shots")).made;
    if (word) return await saveAll([{ name: `${base}.docx`, blob: await wordOf(blob, items.length, tell) }], "");
    const shots = await picturesOf(blob, items.length, picture, tell);
    const names = outputNames(base, shots.length, picture.type === "png" ? "png" : "jpg");
    if (shots.length === 1) return await saveAll([{ name: names[0], blob: shots[0] }], "");
    const { zipBlobs } = await import("../../lib/video/zip");
    await saveAll([{ name: `${base}.zip`, blob: await zipBlobs(shots.map((blob, at) => ({ name: names[at], blob }))) }], "");
  } finally {
    saving--;
    tell(-1);
  }
}
const other = () => app.mode === "jpg" || app.mode === "word";

const main = $<HTMLButtonElement>("#export");
main.addEventListener("click", () => !busy() && !reading() && void work(main, t("Listo"), async () => {
  const base = cleanName(nameBox.value.trim(), defaultName());
  if (other()) await saveOther(app.state.items, base);
  else {
    if (app.mode === "read" && !(await readAll())) throw new Error("stopped");
    await save(allGroups(), base);
  }
  app.saved = true;
}));
main.addEventListener("settled", changed);
$("#only").addEventListener("click", async () => {
  const chosen = app.state.items.filter((item) => picked.has(item.id));
  if (!chosen.length || busy() || reading() || share >= 0) return;
  toast(t("Preparando…"));
  try {
    if (other()) await saveOther(chosen, `${cleanName(nameBox.value.trim(), defaultName())}-${t("páginas")}`);
    else await save([chosen], `${cleanName(nameBox.value.trim(), defaultName())}-${t("páginas")}`);
    toast(count(chosen.length, "Descargamos {0} página", "Descargamos {0} páginas"));
  } catch (error) {
    console.error(error);
    toast(t("No se pudo descargar. Inténtalo de nuevo."));
  }
});
addEventListener("beforeunload", (event) => {
  if (!app.saved && app.state.items.length) event.preventDefault();
});

/* ---------- judging the result ---------- */
let side = "after";
showInstead(() => {
  if (app.mode !== "compress" || side !== "after" || !result || result.sign !== signOf(allGroups())) return null;
  for (const [at, group] of result.groups.entries()) {
    const page = group.findIndex((item) => item.id === app.at);
    if (page >= 0) return { file: resultView(result, at), page };
  }
  return null;
});
const views = new WeakMap<Blob, Viewable>();
let made = 0;
function resultView({ made: files }: Result, at: number): Viewable {
  const { blob } = files[at];
  let view = views.get(blob);
  if (!view) views.set(blob, (view = { id: `made${++made}`, blob, password: app.password || undefined }));
  return view;
}

/* ---------- drawing the page ---------- */
const list = $("#list");
const rows = new Map<number, HTMLElement>();
function rowOf(doc: Doc): HTMLElement {
  const known = rows.get(doc.id);
  if (known) return known;
  const remove = el("button", { type: "button", class: "x", "aria-label": t("Quitar {0}", doc.name), onclick: () => removeDoc(doc) });
  remove.append(line("M6 6l12 12M18 6L6 18", 18));
  const row = el(
    "div",
    { class: "ph" },
    el("button", { type: "button", onclick: () => { if (app.mode === "bank") showDoc(doc.id); else if (lone()) { app.at = app.state.items.find((item) => item.source === doc.id)?.id ?? app.at; changed(); } else chooseDoc(doc.id); } }, el("span", { class: "blank" }), el("span", {}, el("b", {}, doc.name), el("small", {}))),
    remove,
  );
  rows.set(doc.id, row);
  return row;
}
function drawList() {
  const inUse = new Set(used().map((doc) => doc.id));
  const shown = [...docs.values()].filter((doc) => doc.state !== "ready" || inUse.has(doc.id));
  const wanted = shown.map(rowOf);
  if (wanted.length !== list.children.length || wanted.some((row, at) => list.children[at] !== row)) list.replaceChildren(...wanted);
  for (const id of rows.keys()) if (!docs.has(id)) rows.delete(id);
  $("#count").textContent = shown.length ? String(shown.length) : "";
  for (const doc of shown) {
    const row = rows.get(doc.id)!;
    row.style.setProperty("--own", doc.color);
    const mine = app.state.items.filter((item) => item.source === doc.id);
    row.classList.toggle("on", app.mode === "bank" ? shown.length > 1 && doc.id === bankDoc() : !lone() && mine.length > 0 && mine.length < app.state.items.length && mine.every((item) => picked.has(item.id)));
    $("small", row).textContent = {
      opening: t("Abriendo…"),
      locked: t("Pide contraseña"),
      bad: t("No se pudo abrir"),
      ready: `${count(mine.length, "{0} página", "{0} páginas")} · ${bytes(doc.size)}`,
    }[doc.state];
    const key = viewOf(doc).id;
    if (doc.state === "ready" && row.dataset.shown !== key) {
      row.dataset.shown = key;
      thumbOf(viewOf(doc), 0).then(
        (src) => row.dataset.shown === key && $(".blank, img", row).replaceWith(el("img", { src, alt: "" })),
        () => undefined,
      );
    }
  }
}

$("#shot-dpi").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (button) set({ picture: { ...app.state.settings.picture, dpi: Number(button.value) } });
});
const LEVEL_NOTES: Record<Level, string> = {
  none: t("Sin tocar las imágenes."),
  high: t("Para imprimir. Casi no se nota la diferencia."),
  medium: t("Para leer en pantalla y mandar por correo o WhatsApp."),
  low: t("El más ligero. Las fotos pierden detalle."),
  target: t("Buscamos la mejor calidad que quepa en ese peso."),
};
const segs = {
  split: bindSeg("split", (value) => set({ split: value as Split })),
  paper: bindSeg("paper", (value) => void setPaper({ size: value as PaperName })),
  margin: bindSeg("margin", (value) => void setPaper({ margin: Number(value) })),
  shot: bindSeg("shot-type", (value) => set({ picture: { ...app.state.settings.picture, type: value === "png" ? "png" : "jpeg" } })),
  side: bindSeg("side", (value) => { side = value; changed(); }),
};
bindSeg("zoom", setZoom);
bindSeg("cards", (value) => $("#grid").style.setProperty("--card", value));

function drawPanel() {
  const { mode, state: { settings, items } } = app;
  const photos = used().some((doc) => doc.kind === "photo");
  for (const box of document.querySelectorAll<HTMLElement>("[data-for]")) {
    const ways = box.dataset.for!.split(" ");
    box.hidden = !ways.includes(mode) && !(ways.includes("photos") && mode === "organize" && photos);
  }
  segs.split.set(settings.split);
  segs.paper.set(app.paper.size);
  segs.margin.set(String(app.paper.margin));
  $("#every-box").hidden = settings.split !== "every";
  $("#split-note").textContent = {
    one: t("Todo queda en un solo archivo."),
    cuts: t("Toca las tijeras entre dos páginas para cortar ahí."),
    each: t("Un archivo por página."),
    every: t("Un archivo cada tantas páginas."),
  }[settings.split];
  const every = $<HTMLInputElement>("#every");
  if (document.activeElement !== every) every.value = String(settings.every);
  for (const button of document.querySelectorAll<HTMLButtonElement>("#levels button")) button.setAttribute("aria-pressed", String(button.value === settings.level));
  $("#level-note").textContent = LEVEL_NOTES[settings.level];
  $("#target-box").hidden = settings.level !== "target";
  const target = $<HTMLInputElement>("#target");
  if (document.activeElement !== target) target.value = String(settings.target / 1000);
  for (const id of ["#turn-back", "#turn", "#double", "#remove"]) $<HTMLButtonElement>(id).disabled = !picked.size;
  $("#weave").hidden = items.length < 4;
  $("#picked").textContent = pickedText();
  $("#pick-all").textContent = picked.size && picked.size === items.length ? t("Ninguna") : t("Todas");
  segs.shot.set(settings.picture.type);
  $("#shot-dpi").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === String(settings.picture.dpi))));
  const word = $<HTMLInputElement>("#password");
  if (word.value !== app.password) word.value = app.password;
  $("#weak").hidden = !app.password || app.password.length >= 8;
  $("#lock-note").hidden = !app.password;
}

function chip(name: string, mode: Mode, off: () => void): HTMLElement {
  const tab = tabs.find((item) => item.dataset.mode === mode);
  const remove = el("button", { type: "button", "aria-label": t("Quitar: {0}", name), onclick: off });
  remove.append(line("M6 6l12 12M18 6L6 18", 14));
  return el("span", {}, el("button", { type: "button", onclick: () => tab?.click() }, name), remove);
}
let chips = "";
function drawFoot() {
  const { items, settings } = app.state;
  const apart = other();
  const groups = apart ? [items] : allGroups();
  const from = used();
  const before = from.reduce((sum, doc) => sum + doc.size * (items.filter((item) => item.source === doc.id).length / doc.pages), 0);
  const fresh = result && items.length && !apart && result.sign === signOf(groups) ? result : null;
  const sum = $("#sum");
  const note = $("#sum-note");
  sum.hidden = note.hidden = !items.length;
  note.textContent = "";
  if (items.length) {
    const pages = count(items.length, "{0} página", "{0} páginas");
    if (fresh && settings.level !== "none") {
      const after = fresh.made.reduce((all, one) => all + one.blob.size, 0);
      const part = Math.min(99, Math.round((1 - after / before) * 100));
      sum.replaceChildren(`${bytes(before)} → ${bytes(after)}`, ...(part > 0 ? [" · ", el("strong", {}, t("{0} % menos", part))] : []));
      if (fresh.made.some((one) => !one.fits)) note.textContent = t("No se pudo bajar más sin volverlo ilegible.");
      else if (part < 5) note.textContent = t("Ya estaba ligero: casi todo su peso es texto y dibujos, no fotos.");
    } else if (share >= 0) sum.textContent = t("Convirtiendo… {0} %", Math.round(share * 100));
    else if (settings.level !== "none" && !apart && queued !== failed) {
      sum.textContent = running ? t("Comprimiendo… {0} %", Math.round(running.share * 100)) : t("Comprimiendo…");
    } else sum.textContent = `${pages} · ${bytes(before)}`;
    if (!note.textContent && !apart && from.some((doc) => doc.signed)) note.textContent = t("Trae una firma electrónica certificada. Al cambiar el PDF deja de ser válida: guarda también el original.");
  }
  note.hidden = !note.textContent;
  $("#was-locked").hidden = apart || !!app.password || !from.some((doc) => doc.wasLocked);

  const covers = items.reduce((sum, item) => sum + item.marks.filter((mark) => mark.art === COVER).length, 0);
  const words = settings.words && items.some((item) => readingOf(item));
  const key = JSON.stringify([apart && app.mode, settings.level, app.password !== "", groups.length, settings.split, covers, words, !!settings.numbers, !!settings.water]);
  if (key !== chips) {
    chips = key;
    const levels: Record<Level, Text> = { none: "Original", high: "Alta calidad", medium: "Equilibrado", low: "Muy ligero", target: "Peso máximo" };
    $("#extras").replaceChildren(
      ...(groups.length > 1 ? [chip(t("{0} archivos", groups.length), "split", () => set({ split: "one" }))] : []),
      ...(covers ? [chip(count(covers, "{0} zona tapada", "{0} zonas tapadas"), "hide", () => put({ items: app.state.items.map((item) => ({ ...item, marks: item.marks.filter((mark) => mark.art !== COVER) })) }))] : []),
      ...(settings.numbers && app.mode !== "word" ? [chip(t("Numeradas"), "number", () => set({ numbers: null }))] : []),
      ...(settings.water && app.mode !== "word" ? [chip(t("Marca de agua"), "water", () => set({ water: null }))] : []),
      ...(words && app.mode !== "jpg" ? [chip(t("Con texto"), "read", () => set({ words: false }))] : []),
      ...(settings.level !== "none" && !apart ? [chip(t(levels[settings.level]), "compress", () => set({ level: "none" }))] : []),
      ...(app.password && !apart ? [chip(t("Con contraseña"), "lock", () => { app.password = ""; changed(); })] : []),
    );
  }
  $("#extras").hidden = !items.length || !$("#extras").children.length;
  $("#name-box").hidden = !items.length;
  nameBox.placeholder = defaultName();
  if (!main.dataset.state) {
    main.disabled = !items.length || busy() || !!reading();
    const left = app.mode === "read" || app.mode === "word" ? pending().length : 0;
    $("span", main).textContent = items.length && busy() ? t("Abriendo…") :
      app.mode === "word" ? (left ? t("Leer y descargar Word") : t("Descargar Word")) :
      app.mode === "jpg" ? (settings.picture.type === "png" ? count(items.length, "Descargar {0} PNG", "Descargar {0} PNG") : count(items.length, "Descargar {0} JPG", "Descargar {0} JPG")) :
      left ? t("Leer y descargar PDF") : groups.length > 1 ? t("Descargar {0} archivos", groups.length) : t("Descargar PDF");
  }
  const only = $<HTMLButtonElement>("#only");
  only.disabled = busy();
  only.hidden = lone() || !picked.size || picked.size === items.length;
}

const lockBox = $("#unlock");
function drawStage() {
  const { items } = app.state;
  const bank = app.mode === "bank" && items.length > 0;
  const alone = items.length > 0 && app.alone && !bank;
  const locked = [...docs.values()].find((doc) => doc.state === "locked");
  const opening = [...docs.values()].some((doc) => doc.state === "opening");
  $("#start").hidden = items.length > 0 || !!locked || opening;
  $("#wait").hidden = items.length > 0 || !!locked || !opening;
  $("#view").classList.toggle("table", !alone && !bank && items.length > 0);
  $("#view").classList.toggle("wide", alone);
  $("#grid").hidden = !items.length || alone || bank;
  $("#ledger").hidden = !bank;
  $("#view").classList.toggle("ledger", bank);
  $("#sheet").hidden = !alone;
  $("#dock").hidden = !items.length || alone || bank;
  $("#dock-alone").hidden = !alone;
  $("#all-pages").hidden = lone();
  root.dataset.mode = app.mode;
  tabs.forEach((tab) => {
    const on = tab.dataset.mode === app.mode;
    tab.classList.toggle("on", on);
    if (on) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });
  const inside = restList.querySelector("a.on");
  rest.classList.toggle("on", !!inside);
  $("span", rest).textContent = inside?.textContent ?? t("Más");
  lockBox.hidden = !locked;
  if (locked && lockBox.dataset.doc !== String(locked.id)) {
    lockBox.dataset.doc = String(locked.id);
    $("#unlock-name").textContent = t("«{0}» tiene contraseña", locked.name);
    $("#unlock-bad").hidden = true;
    const input = $<HTMLInputElement>("#unlock-word");
    input.value = "";
    input.focus();
  }
  if (alone) {
    const at = items.findIndex((item) => item.id === app.at);
    $("#where").textContent = t("{0} de {1}", at + 1, items.length);
    $<HTMLButtonElement>("#prior").disabled = at <= 0;
    $<HTMLButtonElement>("#next").disabled = at >= items.length - 1;
    const ready = app.mode === "compress" && !!result && result.sign === signOf(allGroups()) && app.state.settings.level !== "none";
    $("#side").hidden = !ready;
    segs.side.set(side);
    drawSheet();
  } else if (items.length && !bank) drawGrid();
}
onChange(() => {
  ahead();
  drawList();
  drawPanel();
  drawStage();
  drawFoot();
  drawSigner();
  drawCovers();
  drawStamps();
  drawReader();
  sweepReadings();
  forgetReadings();
  drawBank();
});

/* ---------- controls ---------- */
$("#levels").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  touched = true;
  if (button) set({ level: button.value as Level });
});
$("#targets").replaceChildren(
  ...[500, 1000, 2000, 5000, 10_000].map((target) => el("button", { type: "button", onclick: () => set({ target }) }, bytes(target * 1000))),
);
$("#target").addEventListener("input", (event) => {
  const value = Number((event.target as HTMLInputElement).value);
  if (value >= 0.02 && value <= 500) set({ target: Math.round(value * 1000) }, "target");
});
$("#every").addEventListener("input", (event) => {
  const value = Math.round(Number((event.target as HTMLInputElement).value));
  if (value >= 1 && value <= 5000) set({ every: value }, "every");
});
$("#turn-back").addEventListener("click", () => turnPicked(-90));
$("#turn").addEventListener("click", () => turnPicked(90));
$("#double").addEventListener("click", doublePicked);
$("#remove").addEventListener("click", removePicked);
$("#reverse").addEventListener("click", reverse);
$("#weave").addEventListener("click", weave);
$("#pick-all").addEventListener("click", () => (picked.size === app.state.items.length ? chooseNone() : chooseAll()));
$("#look").addEventListener("click", () => openAlone([...app.state.items].find((item) => picked.has(item.id))?.id ?? app.state.items[0].id));
const pages = $<HTMLInputElement>("#pages");
pages.addEventListener("input", () => pages.setAttribute("aria-invalid", String(!chooseText(pages.value))));
$("#all-pages").addEventListener("click", () => { app.alone = false; changed(); });
$("#prior").addEventListener("click", () => step(-1));
$("#next").addEventListener("click", () => step(1));
addEventListener("keydown", (event) => {
  if (!app.alone || app.mode === "bank" || (event.target as Element).closest?.("input, textarea, .mark, [role=slider]")) return;
  if (event.key === "ArrowRight" || event.key === "PageDown") step(1);
  else if (event.key === "ArrowLeft" || event.key === "PageUp") step(-1);
  else if (event.key === "Escape" && !lone()) $("#all-pages").click();
  else return;
  event.preventDefault();
});
const word = $<HTMLInputElement>("#password");
word.addEventListener("input", () => {
  app.password = word.value;
  app.saved = false;
  changed();
});
$("#go-lock").addEventListener("click", () => {
  tabs.find((tab) => tab.dataset.mode === "lock")?.click();
  requestAnimationFrame(() => requestAnimationFrame(() => word.focus()));
});
$("#show-word").addEventListener("click", (event) => {
  const show = word.type === "password";
  word.type = show ? "text" : "password";
  (event.currentTarget as HTMLElement).textContent = show ? t("Ocultar") : t("Mostrar");
});
lockBox.addEventListener("submit", async (event) => {
  event.preventDefault();
  const doc = docs.get(Number(lockBox.dataset.doc));
  const input = $<HTMLInputElement>("#unlock-word");
  if (!doc || !input.value) return;
  const open = await unlock(doc, input.value);
  $("#unlock-bad").hidden = open;
  if (!open) input.select();
});
$("#unlock-skip").addEventListener("click", () => {
  const doc = docs.get(Number(lockBox.dataset.doc));
  if (doc) removeDoc(doc);
});

takeFiles((files) => {
  if (!touched) {
    touched = true;
    go(app.mode);
  }
  add(files);
});
go(root.dataset.mode as Mode);
