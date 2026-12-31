import { count, LANG, LOCALE, t, type Text } from "../../lib/i18n";
import type { Kind } from "../../lib/invoices/cfdi";
import type { Answers, Ask, Pile, Row, Style } from "../../lib/invoices/invoices.worker";
import type { Naming } from "../../lib/invoices/names";
import { NOTICES } from "../../lib/invoices/notices";
import { saveFile } from "../../lib/files";
import { bytes } from "../../lib/image/plan";
import { plain } from "../../lib/tools";
import { takeFiles } from "../files";
import { $, bindSeg, bindToggle, el, store, toast } from "../ui";

/* ---------- the worker ---------- */
let worker: Worker | null = null;
let last = 0;
const pending = new Map<number, { done(answer: unknown): void; fail(error: Error): void }>();
let progress = (_: number) => {};

function start(): Worker {
  // The worker takes its language from its name, which the bundler wants written out.
  const made = LANG === "en"
    ? new Worker(new URL("../../lib/invoices/invoices.worker.ts", import.meta.url), { type: "module", name: "en" })
    : new Worker(new URL("../../lib/invoices/invoices.worker.ts", import.meta.url), { type: "module", name: "es" });
  made.onmessage = ({ data }) => {
    if ("progress" in data) return progress(data.progress);
    if ("read" in data) {
      $("#invite").textContent = t("Van {0} archivos…", number.format(data.read));
      return;
    }
    const one = pending.get(data.id);
    pending.delete(data.id);
    if (data.failed) one?.fail(new Error(data.failed));
    else one?.done(data.answer);
  };
  made.onerror = (event) => {
    console.error(event.message);
    made.terminate();
    worker = null;
    pending.forEach(({ fail }) => fail(new Error("Stopped")));
    pending.clear();
  };
  return made;
}
function ask<K extends Ask["kind"]>(question: Extract<Ask, { kind: K }>): Promise<Answers[K]> {
  worker ??= start();
  const id = ++last;
  return new Promise((resolve, reject) => {
    pending.set(id, { done: resolve as (answer: unknown) => void, fail: reject });
    worker!.postMessage({ id, ask: question });
  });
}

/* ---------- state ---------- */
const number = new Intl.NumberFormat(LOCALE);
const money = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pay = (cents: number) => `${cents < 0 ? "−" : ""}$${money.format(Math.abs(cents) / 100)}`;
const KINDS: Record<Kind, Text> = { I: "Factura", E: "Nota de crédito", P: "Pago", N: "Nómina", T: "Traslado", R: "Retenciones" };
const FILTERS: { id: string; name: Text; fits(row: Row): boolean; hot?: true }[] = [
  { id: "all", name: "Todas", fits: () => true },
  { id: "out", name: "Emitidas", fits: (row) => row.side === "out" && "IE".includes(row.kind) },
  { id: "in", name: "Recibidas", fits: (row) => row.side === "in" && "IE".includes(row.kind) },
  { id: "open", name: "Con saldo pendiente", fits: (row) => row.owed > 0 },
  { id: "pay", name: "Pagos", fits: (row) => row.kind === "P" },
  { id: "slip", name: "Nómina", fits: (row) => row.kind === "N" },
  { id: "held", name: "Retenciones", fits: (row) => row.kind === "R" },
  { id: "move", name: "Traslados", fits: (row) => row.kind === "T" },
  { id: "off", name: "Canceladas y sustituidas", fits: (row) => row.state !== "on" },
  { id: "look", name: "Por revisar", fits: (row) => row.notices.length > 0, hot: true },
];
interface Saved extends Style, Naming {
  logo: string;
  xml: boolean;
}
const KEY = "holi.invoices";
const saved: Saved = { color: "#0f5c4a", paper: "letter", name: "full", folders: "none", logo: "", xml: true, ...store.read<Partial<Saved>>(KEY) };
const keep = () => store.write(KEY, saved);
const style = (): Style => ({ color: saved.color, paper: saved.paper });

let pile: Pile | null = null;
let filter = "all";
let single = false;
let rows: Row[] = [];
let words = new Map<number, string>();
const me = $<HTMLSelectElement>("#me");
const period = $<HTMLSelectElement>("#period");
const find = $<HTMLInputElement>("#find");

/* ---------- opening ---------- */
let opening = false;
let building = false;
async function open(files: File[]): Promise<void> {
  if (opening || building) return;
  opening = true;
  $("#app").classList.add("busy");
  $("#invite").textContent = t("Leyendo tus facturas…");
  if (pile) toast(t("Leyendo tus facturas…"));
  try {
    const found = await ask({ kind: "open", files });
    if (!found.rows.length) {
      toast(found.listed ? t("Es la lista del SAT. Agrega también los XML de tus facturas.") : found.broken.length ? count(found.broken.length, "No pudimos leer {0} archivo: puede estar incompleto.", "No pudimos leer {0} archivos: pueden estar incompletos.") : t("Ahí no hay facturas. Busca archivos XML o el ZIP que baja del SAT."));
      return;
    }
    show(found);
    const notes = [
      found.broken.length && count(found.broken.length, "No pudimos leer {0} archivo: puede estar incompleto.", "No pudimos leer {0} archivos: pueden estar incompletos."),
      !found.added && !found.broken.length && !found.listed && t("Ahí no hay facturas. Busca archivos XML o el ZIP que baja del SAT."),
      found.repeated && count(found.repeated, "{0} factura estaba repetida y se cuenta una vez.", "{0} facturas estaban repetidas y se cuentan una vez."),
    ].filter((note): note is string => !!note);
    if (notes.length) toast(notes.join(" "));
    else $("#toast").classList.remove("on");
  } catch (error) {
    console.error(error);
    toast(t("No se pudo, intenta de nuevo"));
  } finally {
    opening = false;
    $("#app").classList.remove("busy");
    $("#invite").textContent = t("Suelta tus facturas XML o el ZIP del SAT");
  }
}

function show(found: Pile): void {
  pile = found;
  words = new Map(found.rows.map((row) => [row.id, plain([row.title, row.who, row.rfc, row.uuid, row.concept, (Math.abs(row.total) / 100).toFixed(2), money.format(Math.abs(row.total) / 100), row.date.slice(0, 10)].join(" "))]));
  $("#app").classList.add("full");
  $("#how").hidden = $("#start").hidden = true;
  $("#pile").hidden = $("#book").hidden = false;
  $<HTMLFieldSetElement>("#options").disabled = false;
  me.replaceChildren(...found.people.map((one) => el("option", { value: one.rfc }, `${one.rfc} · ${one.name}`)));
  me.value = found.me;
  const months = [...new Set(found.rows.map((row) => row.date.slice(0, 7)).filter(Boolean))].sort().reverse();
  const years = [...new Set(months.map((month) => month.slice(0, 4)))];
  const before = period.value;
  const name = new Intl.DateTimeFormat(LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });
  period.replaceChildren(
    el("option", { value: "" }, t("Todo")),
    ...(years.length > 1 ? years.map((year) => el("option", { value: year }, year)) : []),
    ...months.map((month) => el("option", { value: month }, name.format(Date.parse(`${month}-01`)))),
  );
  period.value = [...period.options].some((option) => option.value === before) ? before : "";
  $("#listed").textContent = found.listed ? t("Con la lista del SAT: ya se sabe cuáles están canceladas.") : t("¿Quieres saber cuáles están canceladas? Agrega también el TXT de Metadata que baja del SAT.");
  draw();
}
function draw(): void {
  if (!pile) return;
  const inside = pile.rows.filter((row) => row.date.startsWith(period.value));
  if (!FILTERS.some((one) => one.id === filter && inside.some(one.fits))) filter = "all";
  $("#filters").replaceChildren(
    ...FILTERS.flatMap(({ id, name, fits, hot }) => {
      const many = inside.filter(fits).length;
      if (!many && id !== "all") return [];
      return [el("button", { type: "button", class: hot ? "fil hot" : "fil", "aria-pressed": String(filter === id), onclick: () => {
        filter = id;
        draw();
        $(`#filters [aria-pressed="true"]`).focus();
      } }, el("span", {}, t(name)), el("small", {}, number.format(many)))];
    }),
  );
  const { fits } = FILTERS.find((one) => one.id === filter)!;
  const asked = plain(find.value).split(/\s+/).filter(Boolean);
  rows = inside.filter((row) => fits(row) && asked.every((word) => words.get(row.id)!.includes(word))).sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id);
  const add = (side: Row["side"], what: "pesos" | "owed" | "vat") => rows.reduce((all, row) => (row.side === side && (what === "owed" ? row.state === "on" : row.counts) ? all + row[what] : all), 0);
  const card = (name: string, value: string, note = "") => el("div", {}, el("span", {}, name), el("b", { title: value }, value), el("small", {}, note || "\u00a0"));
  $("#strip").replaceChildren(
    card(t("Facturaste"), pay(add("out", "pesos")), t("IVA {0}", pay(add("out", "vat")))),
    card(t("Te facturaron"), pay(add("in", "pesos")), t("IVA {0}", pay(add("in", "vat")))),
    card(t("Por cobrar"), pay(add("out", "owed")), t("Según estos archivos")),
    card(t("Por pagar"), pay(add("in", "owed")), t("Según estos archivos")),
  );
  $("#shown").textContent = count(rows.length, "{0} factura", "{0} facturas").replace(String(rows.length), number.format(rows.length));
  $("#none").hidden = rows.length > 0;
  const box = $("#rows");
  box.hidden = !rows.length;
  box.replaceChildren();
  box.scrollTop = 0;
  more();
  rest();
}

/** Rows come in batches, so ten thousand invoices do not freeze the page. */
const BATCH = 200;
function more(): void {
  const box = $("#rows");
  const from = box.children.length;
  if (from >= rows.length) return;
  box.append(...rows.slice(from, from + BATCH).map(rowOf));
}
$("#rows").addEventListener("scroll", () => {
  const box = $("#rows");
  if (box.scrollTop + box.clientHeight > box.scrollHeight - 1500) more();
}, { passive: true });

const dates = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
const dateOf = (date: string) => (date ? dates.format(Date.parse(date.slice(0, 10))) : "");
const kindOf = (row: Row) => (row.kind !== "I" ? t(KINDS[row.kind]) : row.side === "out" ? t("Emitida") : row.side === "in" ? t("Recibida") : t("Factura"));
function rowOf(row: Row): HTMLElement {
  const off = row.state !== "on";
  const note = off ? (row.state === "cancelled" ? t("Cancelada") : t("Sustituida")) : row.notices.length ? count(row.notices.length, "{0} aviso", "{0} avisos") : row.owed ? t("Falta {0}", pay(row.owed)) : "";
  return el("div", { role: "listitem" },
    el("button", { type: "button", class: off ? "bill off" : "bill", onclick: () => view(rows.indexOf(row)) },
      el("time", { dateTime: row.date }, dateOf(row.date)),
      el("span", { class: `id ${row.side}` }, el("b", {}, row.title), el("small", {}, kindOf(row))),
      el("span", { class: "who" }, el("b", {}, row.who || "—"), el("small", {}, row.concept)),
      el("span", { class: "sum" }, el("b", {}, pay(row.total), row.currency !== "MXN" && row.currency !== "XXX" ? ` ${row.currency}` : ""), el("small", { class: off || row.notices.length ? "hot" : "" }, note || "\u00a0"))));
}

me.addEventListener("change", async () => {
  try {
    show(await ask({ kind: "me", rfc: me.value }));
  } catch (error) {
    console.error(error);
    toast(t("No se pudo, intenta de nuevo"));
  }
});
period.addEventListener("change", draw);
let wait = 0;
find.addEventListener("input", () => {
  clearTimeout(wait);
  wait = window.setTimeout(draw, 120);
});
$("#clear").addEventListener("click", () => {
  if (building) return;
  void ask({ kind: "clear" });
  pile = null;
  rows = [];
  filter = "all";
  find.value = "";
  $("#app").classList.remove("full");
  $("#how").hidden = $("#start").hidden = false;
  $("#pile").hidden = $("#book").hidden = true;
  $<HTMLFieldSetElement>("#options").disabled = true;
  $("#rows").replaceChildren();
  rest();
});

/* ---------- one invoice ---------- */
const dialog = $<HTMLDialogElement>("#view");
const leaves = $("#leaves");
let at = -1;
let turn = 0;
function view(place: number): void {
  if (place < 0 || place >= rows.length) return;
  at = place;
  const row = rows[at];
  $("#view-title").textContent = `${kindOf(row)} ${row.title}`;
  $("#view-who").textContent = [row.who, dateOf(row.date), `${pay(row.total)} ${row.currency === "XXX" ? "" : row.currency}`.trim()].filter(Boolean).join(" · ");
  $("#view-notices").replaceChildren(...row.notices.map((notice) => el("li", {}, t(NOTICES[notice.id], ...notice.values))));
  $("#view-notices").hidden = !row.notices.length;
  const check = $<HTMLAnchorElement>("#check");
  check.hidden = !row.url;
  if (row.url) check.href = row.url;
  $<HTMLButtonElement>("#prev").disabled = !at;
  $<HTMLButtonElement>("#next").disabled = at === rows.length - 1;
  if (!dialog.open) dialog.showModal();
  leaves.scrollTop = 0;
  void drawLeaves(row.id);
}
async function drawLeaves(id: number): Promise<void> {
  const mine = ++turn;
  const width = Math.round(Math.min(760, leaves.clientWidth - 24) * Math.min(2.5, Math.max(1.5, devicePixelRatio || 1)));
  try {
    for (let page = 0, pages = 1; page < pages; page++) {
      const found = await ask({ kind: "page", id, page, width, style: style() });
      if (!found) return;
      if (mine !== turn) return found.image.close();
      pages = found.pages;
      const canvas = el("canvas", { width: found.image.width, height: found.image.height, role: "img", "aria-label": t("Página {0} de {1}", page + 1, pages) });
      canvas.getContext("bitmaprenderer")!.transferFromImageBitmap(found.image);
      // The old invoice stays until the new one is ready, so nothing blinks.
      if (!page) leaves.replaceChildren(canvas);
      else leaves.append(canvas);
    }
  } catch (error) {
    console.error(error);
    if (mine === turn) toast(t("No se pudo, intenta de nuevo"));
  }
}
$("#prev").addEventListener("click", () => view(at - 1));
$("#next").addEventListener("click", () => view(at + 1));
$("#close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
dialog.addEventListener("close", () => { turn++; leaves.replaceChildren(); });
dialog.addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") view(at - 1);
  if (event.key === "ArrowRight") view(at + 1);
});

/* ---------- options ---------- */
const colors = [...document.querySelectorAll<HTMLButtonElement>("#color .sw")];
const pickColor = (color: string) => colors.forEach((one) => one.setAttribute("aria-pressed", String(one.value === color)));
colors.forEach((one) => one.addEventListener("click", () => {
  saved.color = one.value;
  pickColor(one.value);
  keep();
}));
bindSeg("paper", (value) => { saved.paper = value as Style["paper"]; keep(); }).set(saved.paper);
bindSeg("single", (value) => {
  single = value === "one";
  $("#naming").hidden = single;
  rest();
});
bindToggle("xml", (on) => { saved.xml = on; keep(); })(saved.xml);
for (const key of ["name", "folders"] as const) {
  const select = $<HTMLSelectElement>(`#${key}`);
  select.value = saved[key];
  select.addEventListener("change", () => {
    Object.assign(saved, { [key]: select.value });
    keep();
  });
}
pickColor(saved.color);

/** Browsers only open an SVG as an image of the page. One that says no size gets a wide one. */
async function drawing(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = el("img", { src: url });
    await image.decode();
    image.width = image.naturalWidth || 600;
    image.height = image.naturalHeight || 300;
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}
/** A small copy is enough for the corner of a page, and it fits in the browser's own notes. */
async function shrink(file: Blob): Promise<string> {
  const image = file.type === "image/svg+xml" ? await drawing(file) : await (await import("../../lib/image/open")).openPhoto(file);
  const scale = Math.min("close" in image ? 1 : Infinity, 600 / image.width, 300 / image.height);
  const canvas = el("canvas", { width: Math.max(1, Math.round(image.width * scale)), height: Math.max(1, Math.round(image.height * scale)) });
  const pen = canvas.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  if ("close" in image) image.close();
  return canvas.toDataURL("image/png");
}
async function putLogo(): Promise<void> {
  const label = $("#logo-pick span");
  label.replaceChildren(saved.logo ? el("img", { src: saved.logo, alt: t("Tu logo") }) : t("Poner tu logo"));
  $("#logo-off").hidden = !saved.logo;
  if (saved.logo) await ask({ kind: "logo", file: await dataBlob(saved.logo) });
  else if (worker) await ask({ kind: "logo", file: null });
}
/** Our own security rules do not let the page fetch a data address. */
const dataBlob = (url: string): Blob => new Blob([Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (letter) => letter.charCodeAt(0))], { type: "image/png" });
$<HTMLInputElement>("#logo").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    saved.logo = await shrink(file);
    await putLogo();
    if (!keep()) toast(t("Tu logo sirve ahora, pero este navegador no lo pudo recordar."));
  } catch (error) {
    console.error(error);
    toast(t("No pudimos abrir esa foto."));
  }
});
$("#logo-off").addEventListener("click", () => {
  saved.logo = "";
  keep();
  void putLogo();
});

/* ---------- downloads ---------- */
const excel = $<HTMLButtonElement>("#excel");
const pdf = $<HTMLButtonElement>("#pdf");
const one = $<HTMLButtonElement>("#save-one");
/** What is on screen is what gets downloaded, and the button says how many. */
function rest(): void {
  const many = number.format(rows.length);
  const all = !pile || rows.length === pile.rows.length;
  for (const [button, text] of [[excel, all ? t("Descargar Excel") : t("Excel de estas {0}", many)], [pdf, all && rows.length < 2 ? t("Descargar PDF") : single ? t("Un PDF con las {0}", many) : t("Descargar {0} PDF", many)]] as const) {
    if (button.dataset.state) continue;
    button.disabled = !rows.length || building;
    $("span", button).textContent = text;
  }
}
const label = () => [t("Facturas"), pile?.me, period.value].filter(Boolean).join(" ");
async function run(button: HTMLButtonElement, job: () => Promise<Blob | null>, name: () => string): Promise<void> {
  if (building) return;
  building = true;
  const caption = $("span", button);
  const before = caption.textContent;
  button.dataset.state = "run";
  button.dataset.progress = "";
  button.style.setProperty("--done", "0");
  caption.textContent = t("Preparando…");
  progress = (done) => {
    button.style.setProperty("--done", String(done));
    caption.textContent = t("{0} % listo", Math.floor(done * 100));
  };
  try {
    const file = await job();
    delete button.dataset.progress;
    if (file) {
      await saveFile(name(), file, []);
      button.dataset.state = "ok";
      caption.textContent = t("Listo, {0}", bytes(file.size));
    } else {
      delete button.dataset.state;
      toast(t("Detenido"));
    }
  } catch (error) {
    console.error(error);
    delete button.dataset.progress;
    button.dataset.state = "bad";
    caption.textContent = t("No se pudo, intenta de nuevo");
  }
  progress = () => {};
  building = false;
  $("#stop").hidden = true;
  setTimeout(() => {
    delete button.dataset.state;
    caption.textContent = before;
    rest();
  }, button.dataset.state ? 2600 : 0);
  rest();
}
excel.addEventListener("click", () => void run(excel, () => ask({ kind: "excel", ids: rows.map((row) => row.id) }), () => `${label()}.xlsx`));
pdf.addEventListener("click", () => {
  // Oldest first, as in a folder.
  const ids = rows.map((row) => row.id).reverse();
  const alone = single || (ids.length === 1 && !saved.xml);
  $("#stop").hidden = false;
  void run(pdf, () => ask({ kind: "pdf", ids, style: style(), naming: { name: saved.name, folders: saved.folders }, single, xml: saved.xml }), () => `${label()}.${alone ? "pdf" : "zip"}`);
});
$("#stop").addEventListener("click", () => void ask({ kind: "stop" }));
one.addEventListener("click", () => {
  const row = rows[at];
  void run(one, () => ask({ kind: "pdf", ids: [row.id], style: style(), naming: { name: "full", folders: "none" }, single: true, xml: false }), () => `${[row.date.slice(0, 10), row.who, row.title].join(" ").replace(/[\\/:*?"<>|]+/g, " ").slice(0, 110)}.pdf`);
});

if (saved.logo) void putLogo().catch((error) => {
  console.warn(error);
  saved.logo = "";
  keep();
});
takeFiles((files) => void open(files), { folders: true });
