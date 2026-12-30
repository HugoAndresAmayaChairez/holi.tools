import { count, t, type Text } from "../../lib/i18n";
import { bytes } from "../../lib/image/plan";
import { makePdf, PdfTrouble, type Made } from "../../lib/pdf/engine";
import { cleanName, encode, groupsOf, outputNames, type Item, type Level, type PaperName, type Split } from "../../lib/pdf/plan";
import { thumbOf, type Viewable } from "../../lib/pdf/view";
import { $, bindSeg, el, line, toast, work } from "../ui";
import { saveAll, takeFiles } from "../files";
import { pixelsOf } from "./arts";
import { chooseAll, chooseDoc, chooseNone, chooseText, doublePicked, drawGrid, openAlone, pickedText, removePicked, reverse, turnPicked, weave } from "./grid";
import { bankDoc, drawBank, forgetReadings, showDoc } from "./bank";
import { drawSheet, setZoom, showInstead, step } from "./sheet";
import { drawSigner } from "./signer";
import { add, app, busy, changed, docs, onChange, picked, removeDoc, set, setPaper, unlock, used, viewOf, type Doc, type Mode } from "./state";

/* ---------- sections ---------- */
const root = $(".app");
const tabs = [...document.querySelectorAll<HTMLAnchorElement>(".tabs a[data-mode]")];
function go(mode: Mode) {
  app.mode = mode;
  if (mode === "sign") app.alone = true;
  else app.alone = false;
  if (!app.at) app.at = app.state.items[0]?.id ?? "";
  // Coming here says what is wanted, so the tool starts with a good setting.
  const { settings, items } = app.state;
  if (items.length || touched) {
    if (mode === "compress" && settings.level === "none") set({ level: "medium" });
    if (mode === "split" && settings.split === "one") set({ split: "cuts" });
  }
  changed();
}
let touched = false;
tabs.forEach((tab) =>
  tab.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Same page underneath: changing section keeps the open files.
    event.preventDefault();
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

const signOf = (groups: Item[][]) => {
  const { level, target } = app.state.settings;
  const versions = used().map((doc) => [doc.id, doc.version]);
  return JSON.stringify([groups.map((group) => group.map(({ source, page, turn, marks }) => [source, page, turn, marks])), level, level === "target" ? target : 0, app.password, versions]);
};
const allGroups = () => groupsOf(app.state.items, app.state.settings);

async function make(groups: Item[][]): Promise<Result> {
  const sign = signOf(groups);
  if (result?.sign === sign) return result;
  if (running?.sign === sign && running.work) return running.work;
  const { level, target } = app.state.settings;
  const names = [...new Set(groups.flat().flatMap((item) => item.marks.map((mark) => mark.art)))];
  const pictures = new Map<string, number>();
  const arts = names.flatMap((id) => {
    const art = pixelsOf(id);
    if (!art) return [];
    pictures.set(id, pictures.size);
    return [art];
  });
  const mine = new Set(groups.flat().map((item) => item.source));
  const own: Running = { sign, share: 0 };
  running = own;
  own.work = makePdf(
    {
      sources: used().filter((doc) => mine.has(doc.id)).map((doc) => ({ id: doc.id, blob: doc.pdf, password: doc.password })),
      groups: groups.map((group) => encode(group, pictures)),
      arts, level, target: target * 1000, password: app.password || undefined,
    },
    (share) => {
      own.share = share;
      changed();
    },
  ).then((made) => ({ sign, made, groups })).finally(() => {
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
const main = $<HTMLButtonElement>("#export");
main.addEventListener("click", () => !busy() && void work(main, t("Listo"), async () => {
  await save(allGroups(), cleanName(nameBox.value.trim(), defaultName()));
  app.saved = true;
}));
main.addEventListener("settled", changed);
$("#only").addEventListener("click", async () => {
  const chosen = app.state.items.filter((item) => picked.has(item.id));
  if (!chosen.length || busy()) return;
  toast(t("Preparando…"));
  try {
    await save([chosen], `${cleanName(nameBox.value.trim(), defaultName())}-${t("páginas")}`);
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
    el("button", { type: "button", onclick: () => { if (app.mode === "bank") showDoc(doc.id); else if (app.mode === "sign") { app.at = app.state.items.find((item) => item.source === doc.id)?.id ?? app.at; changed(); } else chooseDoc(doc.id); } }, el("span", { class: "blank" }), el("span", {}, el("b", {}, doc.name), el("small", {}))),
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
    row.classList.toggle("on", app.mode === "bank" ? shown.length > 1 && doc.id === bankDoc() : app.mode !== "sign" && mine.length > 0 && mine.length < app.state.items.length && mine.every((item) => picked.has(item.id)));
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
  const groups = allGroups();
  const from = used();
  const before = from.reduce((sum, doc) => sum + doc.size * (items.filter((item) => item.source === doc.id).length / doc.pages), 0);
  const fresh = result && items.length && result.sign === signOf(groups) ? result : null;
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
    } else if (settings.level !== "none" && queued !== failed) {
      sum.textContent = running ? t("Comprimiendo… {0} %", Math.round(running.share * 100)) : t("Comprimiendo…");
    } else sum.textContent = `${pages} · ${bytes(before)}`;
    if (!note.textContent && from.some((doc) => doc.signed)) note.textContent = t("Trae una firma electrónica certificada. Al cambiar el PDF deja de ser válida: guarda también el original.");
  }
  note.hidden = !note.textContent;
  $("#was-locked").hidden = !!app.password || !from.some((doc) => doc.wasLocked);

  const key = JSON.stringify([settings.level, app.password !== "", groups.length, settings.split]);
  if (key !== chips) {
    chips = key;
    const levels: Record<Level, Text> = { none: "Original", high: "Alta calidad", medium: "Equilibrado", low: "Muy ligero", target: "Peso máximo" };
    $("#extras").replaceChildren(
      ...(groups.length > 1 ? [chip(t("{0} archivos", groups.length), "split", () => set({ split: "one" }))] : []),
      ...(settings.level !== "none" ? [chip(t(levels[settings.level]), "compress", () => set({ level: "none" }))] : []),
      ...(app.password ? [chip(t("Con contraseña"), "lock", () => { app.password = ""; changed(); })] : []),
    );
  }
  $("#extras").hidden = !items.length || !$("#extras").children.length;
  $("#name-box").hidden = !items.length;
  nameBox.placeholder = defaultName();
  if (!main.dataset.state) {
    main.disabled = !items.length || busy();
    $("span", main).textContent = items.length && busy() ? t("Abriendo…") : groups.length > 1 ? t("Descargar {0} archivos", groups.length) : t("Descargar PDF");
  }
  const only = $<HTMLButtonElement>("#only");
  only.disabled = busy();
  only.hidden = app.mode === "sign" || !picked.size || picked.size === items.length;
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
  $("#back").hidden = app.mode === "sign";
  root.dataset.mode = app.mode;
  tabs.forEach((tab) => {
    const on = tab.dataset.mode === app.mode;
    tab.classList.toggle("on", on);
    if (on) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  });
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
$("#back").addEventListener("click", () => { app.alone = false; changed(); });
$("#prior").addEventListener("click", () => step(-1));
$("#next").addEventListener("click", () => step(1));
addEventListener("keydown", (event) => {
  if (!app.alone || app.mode === "bank" || (event.target as Element).closest?.("input, textarea, .mark, [role=slider]")) return;
  if (event.key === "ArrowRight" || event.key === "PageDown") step(1);
  else if (event.key === "ArrowLeft" || event.key === "PageUp") step(-1);
  else if (event.key === "Escape" && app.mode !== "sign") $("#back").click();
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
