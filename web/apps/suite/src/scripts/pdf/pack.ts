import { count, HERE, t } from "../../lib/i18n";
import { askPhoto } from "../../lib/image/ask";
import { bytes } from "../../lib/image/plan";
import { isHeic } from "../../lib/image/heic";
import { closePdf, makePdf, newSource, openPdf, PdfTrouble, photoPage, type Made, type MakeJob } from "../../lib/pdf/engine";
import { numberLine, NUMBERS, packLine, waterLines, WATER_START, type Line } from "../../lib/pdf/ink";
import { coverLines, pairOn, perCover, plainText, sheetsOf, type Entry, type Out, type Papers, type Piece } from "../../lib/pdf/pack";
import { addTurn, cleanName, paperSize, type PaperName } from "../../lib/pdf/plan";
import { pageSize, thumbOf, type PageSize } from "../../lib/pdf/view";
import { saveAll, takeFiles } from "../files";
import { $, bindSeg, bindToggle, el, History, line, toast, work } from "../ui";

/* ---------- what is open ---------- */
interface Open {
  id: string;
  name: string;
  file: File;
  kind: "pdf" | "photo";
  state: "opening" | "ready" | "locked" | "bad";
  source: number;
  pages: number;
  password?: string;
  thumb?: string;
}
interface State {
  title: string;
  papers: Papers[];
  out: Out;
  paper: Exclude<PaperName, "photo">;
  /** Largest size in KB; 0 leaves it as it is. */
  limit: number;
  cover: boolean;
  numbers: boolean;
  stamp: boolean;
  /** Empty follows the name of the application. */
  words: string;
}
const files = new Map<string, Open>();
let state: State = { title: "", papers: [], out: "one", paper: HERE.paper, limit: 5000, cover: false, numbers: false, stamp: false, words: "" };
let saved = true;
const history = new History(state, (value) => {
  state = value;
  saved = false;
  changed();
});
function put(change: Partial<State>, key = "") {
  state = { ...state, ...change };
  history.put(state, key);
  saved = !state.papers.some((one) => one.files.length);
  changed();
}
const edit = (id: string, change: (one: Papers) => Papers, key = "") => put({ papers: state.papers.map((one) => (one.id === id ? change(one) : one)) }, key);
let due = 0;
function changed() {
  due ||= requestAnimationFrame(() => {
    due = 0;
    draw();
    ahead();
  });
}
const fileOf = ({ id }: Piece): Open => files.get(id)!;
const isPhoto = (id: string) => files.get(id)?.kind === "photo";
/** Only what opened well goes into the PDF. */
const readyOf = (one: Papers): Papers => ({ ...one, files: one.files.filter((piece) => fileOf(piece).state === "ready") });
const full = () => state.papers.map(readyOf).filter((one) => one.files.length);
const opening = () => arriving > 0 || state.papers.some((one) => one.files.some((piece) => fileOf(piece).state === "opening"));

/* ---------- opening ---------- */
const bare = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
async function thumb(open: Open) {
  if (open.kind === "pdf") open.thumb = await thumbOf({ id: `pack${open.source}`, blob: open.file, password: open.password }, 0);
  else {
    const photo = await askPhoto(open.file);
    const scale = Math.min(1, 320 / Math.max(photo.width, photo.height));
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [Math.max(1, Math.round(photo.width * scale)), Math.max(1, Math.round(photo.height * scale))];
    canvas.getContext("2d")!.drawImage(photo, 0, 0, canvas.width, canvas.height);
    photo.close();
    open.thumb = URL.createObjectURL(await toBlob(canvas, "image/webp", 0.85));
  }
}
async function load(open: Open) {
  try {
    if (open.kind === "pdf") open.pages = (await openPdf({ id: open.source, blob: open.file, password: open.password })).pages;
    else open.pages = 1;
    // A photo that cannot be shown cannot be used either.
    if (open.kind === "photo") await thumb(open);
    else void thumb(open).then(changed, (error) => console.warn(error));
    open.state = "ready";
  } catch (error) {
    const why = error instanceof PdfTrouble ? error.why : "broken";
    open.state = why === "locked" || why === "password" ? "locked" : "bad";
    if (open.state === "bad") toast(why === "memory" ? t("No alcanzó la memoria para abrir «{0}»", open.name) : t("«{0}» está dañado y no pudimos abrirlo", open.name));
  }
  changed();
}
const kindOf = async (file: File): Promise<Open["kind"] | null> => {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name) || (await file.slice(0, 1024).text()).includes("%PDF-")) return "pdf";
  return (file.type.startsWith("image/") && file.type !== "image/svg+xml") || (await isHeic(file)) ? "photo" : null;
};
let arriving = 0;
let adding: Promise<void> = Promise.resolve();
/** Into one paper, or each file as a paper of its own. */
function add(list: File[], into = "") {
  arriving++;
  adding = adding.then(async () => {
    const fresh: Open[] = [];
    for (const file of list) {
      const kind = await kindOf(file);
      if (kind) fresh.push({ id: crypto.randomUUID(), name: file.name, file, kind, state: "opening", source: newSource(), pages: 0 });
    }
    if (fresh.length < list.length) toast(fresh.length ? t("Dejamos fuera los archivos que no son PDF ni fotos") : t("Elige archivos PDF o fotos"));
    if (!fresh.length) return;
    fresh.forEach((open) => files.set(open.id, open));
    const pieces = fresh.map(({ id }): Piece => ({ id, turn: 0 }));
    // The paper may have been taken off meanwhile.
    if (state.papers.some((one) => one.id === into)) edit(into, (one) => ({ ...one, files: [...one.files, ...pieces] }));
    else put({ papers: [...state.papers, ...pieces.map((piece): Papers => ({ id: crypto.randomUUID(), name: bare(fileOf(piece).name), files: [piece], pair: false }))] });
    for (const open of fresh) await load(open);
  }).catch((error) => console.error(error)).finally(() => {
    arriving--;
    changed();
  });
}

/* ---------- making the PDF ---------- */
const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => canvas.toBlob((blob) => {
    canvas.width = canvas.height = 0;
    if (blob) resolve(blob);
    else reject(new Error("canvas"));
  }, type, quality));
const ruler = document.createElement("canvas").getContext("2d")!;
const bold = (text: string) => {
  ruler.font = "bold 100px Helvetica, Arial, sans-serif";
  return ruler.measureText(text).width / 100;
};
const DPI = 220;
interface Leaf {
  source: number;
  blob: Blob;
  password?: string;
  sizes: PageSize[];
  turn: number;
}
/** Sheets made here, kept while something still uses them. */
const made = new Map<string, Promise<Leaf>>();
async function drawTurned(pen: CanvasRenderingContext2D, piece: Piece, place: (size: PageSize) => PageSize & { x: number; y: number }) {
  const photo = await askPhoto(fileOf(piece).file);
  const side = piece.turn % 180 !== 0;
  const { x, y, width, height } = place(side ? { width: photo.height, height: photo.width } : photo);
  pen.save();
  pen.translate(x + width / 2, y + height / 2);
  pen.rotate((piece.turn * Math.PI) / 180);
  const [w, h] = side ? [height, width] : [width, height];
  pen.drawImage(photo, -w / 2, -h / 2, w, h);
  pen.restore();
  photo.close();
}
async function photoLeaf(pieces: Piece[], paper: State["paper"]): Promise<Leaf> {
  const [width, height] = paperSize({ size: paper, margin: 0 });
  const source = newSource();
  const done = (blob: Blob, size = { width, height }): Leaf => ({ source, blob, sizes: [size], turn: 0 });
  const canvas = document.createElement("canvas");
  if (pieces.length > 1) {
    [canvas.width, canvas.height] = [Math.round((width * DPI) / 72), Math.round((height * DPI) / 72)];
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    const page = { width: canvas.width, height: canvas.height };
    for (const [at, piece] of pieces.entries()) await drawTurned(pen, piece, (size) => pairOn(page, [size, size])[at]);
    return done(await photoPage(await toBlob(canvas, "image/jpeg", 0.92), { size: "photo", margin: 0 }, [width, height]));
  }
  const [piece] = pieces;
  let photo: Blob = fileOf(piece).file;
  if (piece.turn) {
    // Phones refuse canvases larger than this.
    const shot = await askPhoto(photo);
    const scale = Math.min(1, Math.sqrt(16e6 / (shot.width * shot.height)));
    const [w, h] = [shot.width * scale, shot.height * scale].map(Math.round);
    shot.close();
    [canvas.width, canvas.height] = piece.turn % 180 ? [h, w] : [w, h];
    await drawTurned(canvas.getContext("2d")!, piece, () => ({ x: 0, y: 0, width: canvas.width, height: canvas.height }));
    photo = await toBlob(canvas, "image/jpeg", 0.93);
  }
  const blob = await photoPage(photo, { size: paper, margin: 18 });
  // A wide photo gets its sheet on its side.
  return done(blob, await pageSize({ id: `pack${source}`, blob }, 0, 0));
}
function leafOf(pieces: Piece[], paper: State["paper"]): Promise<Leaf> {
  const [{ id, turn }] = pieces;
  const open = files.get(id)!;
  const key = open.kind === "pdf" ? `${id} ${turn}` : `${paper} ${pieces.map((piece) => `${piece.id} ${piece.turn}`).join(" ")}`;
  const known = made.get(key);
  if (known) return known;
  const leaf = open.kind === "photo" ? photoLeaf(pieces, paper) : (async (): Promise<Leaf> => {
    const view = { id: `pack${open.source}`, blob: open.file, password: open.password };
    const sizes: PageSize[] = [];
    for (let page = 0; page < open.pages; page++) sizes.push(await pageSize(view, page, turn));
    return { source: open.source, blob: open.file, password: open.password, sizes, turn };
  })();
  made.set(key, leaf);
  leaf.catch(() => made.delete(key));
  return leaf;
}
/** Sheets that nothing uses any more, also not Undo. */
function sweep() {
  const alive = new Set(history.all().flatMap(({ papers }) => papers.flatMap((one) => one.files.map(({ id }) => id))));
  for (const [key, leaf] of made) {
    if (key.split(" ").filter((part) => part.length === 36).every((id) => alive.has(id))) continue;
    made.delete(key);
    void leaf.then(({ source }) => closePdf(source)).catch(() => undefined);
  }
  for (const [id, open] of files) {
    if (alive.has(id) || open.state === "opening") continue;
    files.delete(id);
    if (open.thumb) URL.revokeObjectURL(open.thumb);
    void closePdf(open.source).catch(() => undefined);
  }
}

const titleOf = () => state.title.trim() || t("Expediente");
const wordsOf = (now: State) => now.words.trim() || (now.title.trim() ? t("Solo para {0}", now.title.trim()) : t("Solo para este trámite"));
interface Result {
  sign: string;
  made: Made[];
  names: string[];
  pages: number;
  before: number;
}
let result: Result | null = null;
let running: { sign: string; share: number; work: Promise<Result> } | null = null;
let failed = "";
const signOf = () => {
  const { title, out, paper, limit, cover, numbers, stamp } = state;
  const listed = cover && out === "one";
  return JSON.stringify([full().map(({ files, pair, name }) => [files, pair, listed || out === "each" ? name : ""]), out, paper, limit, listed && title, numbers, stamp && wordsOf(state)]);
};
class Stale extends Error {}
async function build(sign: string, tell: (share: number) => void, current: () => boolean): Promise<Result> {
  const now = state;
  const papers = full();
  const sources = new Map<number, MakeJob["sources"][number]>();
  const lines: NonNullable<MakeJob["lines"]> = [];
  const ways = papers.map((one) => sheetsOf(one, isPhoto));
  const total = ways.flat().length;
  let done = 0;
  const parts: Leaf[][] = [];
  for (const way of ways) {
    const leaves: Leaf[] = [];
    for (const sheet of way) {
      leaves.push(await leafOf(sheet, now.paper));
      if (!current()) throw new Stale();
      tell((++done / total) * 0.5);
    }
    parts.push(leaves);
  }
  const long = (leaves: Leaf[]) => leaves.reduce((sum, { sizes }) => sum + sizes.length, 0);
  const names = papers.map(({ name }, at) => name.trim() || t("Documento {0}", at + 1));
  const groups = now.out === "one" ? [parts.flat()] : parts;
  let covers = 0;
  if (now.out === "one" && now.cover) {
    const [width, height] = paperSize({ size: now.paper, margin: 0 });
    const page = { width, height };
    const room = perCover(page);
    covers = Math.ceil(names.length / room);
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [8, 8];
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, 8, 8);
    const white = await toBlob(canvas, "image/png", 1);
    let first = covers + 1;
    const entries = names.map((name, at): Entry => {
      const page = first;
      first += long(parts[at]);
      return { name, page };
    });
    const sheets: Leaf[] = [];
    for (let at = 0; at < covers; at++) {
      const blob = await photoPage(white, { size: "photo", margin: 0 }, [width, height]);
      sheets.push({ source: newSource(), blob, sizes: [page], turn: 0 });
      for (const one of coverLines(titleOf(), entries.slice(at * room, (at + 1) * room), at * room, page, bold)) lines.push([0, at, one.text, packLine(one)]);
    }
    groups[0] = [...sheets, ...groups[0]];
  }
  const encoded = groups.map((leaves, group) => {
    const all = long(leaves);
    let at = 0;
    const flat: number[] = [];
    for (const { source, blob, password, sizes, turn } of leaves) {
      sources.set(source, { id: source, blob, password });
      sizes.forEach((size, page) => {
        flat.push(source, page, turn, 0);
        const own: (Line | null)[] = [];
        if (now.stamp && at >= covers) own.push(...waterLines({ ...WATER_START, text: plainText(wordsOf(now)), alpha: 22 }, size, turn, bold));
        if (now.numbers) own.push(numberLine({ ...NUMBERS, form: "of" }, at, all, size, turn, (number) => String(number)));
        for (const one of own) if (one) lines.push([group, at, one.text, packLine(one)]);
        at++;
      });
    }
    return Float32Array.from(flat);
  });
  if (!current()) throw new Stale();
  const files = await makePdf({ sources: [...sources.values()], groups: encoded, arts: [], lines, level: now.limit ? "target" : "none", target: now.limit * 1000 }, (share) => tell(0.5 + share / 2));
  const used = new Set(papers.flatMap((one) => one.files.map(({ id }) => id)));
  return { sign, made: files, names: now.out === "one" ? [titleOf()] : names, pages: groups.reduce((sum, leaves) => sum + long(leaves), 0), before: [...used].reduce((sum, id) => sum + fileOf({ id, turn: 0 }).file.size, 0) };
}
function make(): Promise<Result> {
  const sign = signOf();
  if (result?.sign === sign) return Promise.resolve(result);
  if (running?.sign === sign) return running.work;
  const own = { sign, share: 0 } as NonNullable<typeof running>;
  running = own;
  own.work = build(sign, (share) => { own.share = share; changed(); }, () => running === own).then((done) => {
    if (sign === signOf()) result = done;
    return done;
  }).finally(() => {
    if (running === own) running = null;
    changed();
  });
  return own.work;
}
/** The weight is worked out as soon as things rest. */
let resting = 0;
let queued = "";
let sweeping = 0;
let saving = false;
function ahead() {
  clearTimeout(sweeping);
  sweeping = window.setTimeout(sweep, 6000);
  const sign = full().length && !opening() ? signOf() : "";
  if (sign === queued || saving) return;
  queued = sign;
  clearTimeout(resting);
  if (!sign || result?.sign === sign) return;
  resting = window.setTimeout(() => void make().catch((error) => {
    if (error instanceof Stale || error instanceof PdfTrouble && error.why === "stale") return;
    console.error(error);
    failed = sign;
    changed();
  }), 600);
}

/* ---------- the list ---------- */
const list = $("#papers");
const cards = new Map<string, { root: HTMLElement; key: string }>();
const button = (name: string, icon: string, run: () => void, off = false, size = 18) => {
  const made = el("button", { type: "button", class: "icon", "aria-label": name, title: name, disabled: off, onclick: run });
  made.append(line(icon, size));
  return made;
};
const shift = <T,>(all: T[], at: number, by: number): T[] => {
  const next = [...all];
  next.splice(at + by, 0, ...next.splice(at, 1));
  return next;
};
function dropPaper(one: Papers) {
  put({ papers: state.papers.filter(({ id }) => id !== one.id) });
  if (one.files.length) toast(t("Quitamos «{0}»", one.name || t("Documento")), { name: t("Deshacer"), run: () => history.undo() });
}
function tileOf(one: Papers, piece: Piece, at: number): HTMLElement {
  const open = fileOf(piece);
  const change = (next: Piece[]) => edit(one.id, (now) => ({ ...now, files: next }));
  const face = open.state === "locked" ? el("form", { class: "locked", onsubmit: (event: SubmitEvent) => {
    event.preventDefault();
    const word = $<HTMLInputElement>("input", event.currentTarget as HTMLFormElement).value;
    if (!word) return;
    open.password = word;
    open.state = "opening";
    changed();
    void load(open).then(() => { if (open.state === "locked") toast(t("Esa no es. Revisa mayúsculas y acentos.")); });
  } }, el("input", { type: "password", autocomplete: "off", placeholder: t("Contraseña"), "aria-label": t("Contraseña de {0}", open.name) }), el("button", { type: "submit" }, t("Abrir")))
    : open.thumb ? el("img", { src: open.thumb, alt: "", style: `transform: rotate(${piece.turn}deg)${piece.turn % 180 ? " scale(.74)" : ""}` })
    : el("i", {}, open.state === "opening" ? t("Abriendo…") : open.state === "bad" ? t("No se pudo abrir") : "PDF");
  return el("div", { class: "leaf", "data-state": open.state, title: open.name },
    el("div", { class: "face" }, face, open.kind === "pdf" && open.pages > 1 && el("small", {}, count(open.pages, "{0} página", "{0} páginas"))),
    el("div", { class: "leaf-acts" },
      at > 0 && button(t("Mover «{0}» antes", open.name), "M14.5 6 8.500 12l6 6", () => change(shift(one.files, at, -1))),
      open.state === "ready" && button(t("Girar «{0}»", open.name), "M20 5v5h-5M19.5 10A8 8 0 1 0 20 14", () => change(one.files.map((item) => (item === piece ? { ...item, turn: addTurn(item.turn, 90) } : item)))),
      button(t("Quitar «{0}»", open.name), "M6 6l12 12M18 6L6 18", () => change(one.files.filter((item) => item !== piece)))));
}
function cardOf(one: Papers, at: number): HTMLElement {
  const key = JSON.stringify([one.files, one.pair, at, state.papers.length, one.files.map((piece) => [fileOf(piece).state, fileOf(piece).thumb, fileOf(piece).pages])]);
  let card = cards.get(one.id);
  if (!card) {
    const root = el("li", { class: "paper" });
    const name = el("input", { class: "paper-name", value: one.name, maxLength: 80, "aria-label": t("Nombre del documento"), placeholder: t("Nombre del documento") });
    name.addEventListener("input", () => edit(one.id, (now) => ({ ...now, name: name.value }), `name ${one.id}`));
    root.append(el("header", {}, el("b", { class: "place" }), name, el("span", { class: "paper-acts" })), el("div", { class: "leaves" }), el("label", { class: "pair", hidden: true }));
    root.addEventListener("dragover", () => root.classList.add("into"));
    root.addEventListener("dragleave", (event) => root.contains(event.relatedTarget as Node | null) || root.classList.remove("into"));
    root.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      root.classList.remove("into");
      $(".app").classList.remove("over");
      const dropped = [...(event.dataTransfer?.files ?? [])];
      if (dropped.length) add(dropped, one.id);
    });
    card = { root, key: "" };
    cards.set(one.id, card);
  }
  const { root } = card;
  const name = $<HTMLInputElement>(".paper-name", root);
  if (name.value !== one.name) name.value = one.name;
  if (card.key === key) return root;
  card.key = key;
  root.classList.toggle("missing", !one.files.length);
  $(".place", root).textContent = String(at + 1);
  $(".paper-acts", root).replaceChildren(
    button(t("Subir"), "M6 14.5 12 8.500l6 6", () => put({ papers: shift(state.papers, at, -1) }), !at),
    button(t("Bajar"), "M6 9.500l6 6 6-6", () => put({ papers: shift(state.papers, at, 1) }), at === state.papers.length - 1),
    button(t("Quitar {0}", one.name || t("Documento {0}", at + 1)), "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", () => dropPaper(state.papers.find(({ id }) => id === one.id)!)),
  );
  const input = el("input", { type: "file", accept: "image/*,.heic,.heif,application/pdf,.pdf", multiple: true, "aria-label": t("Agregar fotos o PDF a este documento") });
  input.addEventListener("change", () => {
    const chosen = [...(input.files ?? [])];
    input.value = "";
    if (chosen.length) add(chosen, one.id);
  });
  const more = el("label", { class: "more-files" }, line("M12 6v12M6 12h12", 24), el("span", {}, one.files.length ? t("Agregar") : t("Foto o PDF")), input);
  $(".leaves", root).replaceChildren(...one.files.map((piece, place) => tileOf(one, piece, place)), more);
  const pair = $(".pair", root);
  pair.hidden = one.files.filter(({ id }) => isPhoto(id)).length < 2;
  pair.replaceChildren(el("input", { type: "checkbox", checked: one.pair, onchange: (event: Event) => edit(one.id, (now) => ({ ...now, pair: (event.target as HTMLInputElement).checked })) }), t("Poner dos fotos por hoja, como el frente y la vuelta"));
  return root;
}

/* ---------- drawing the page ---------- */
const titleBox = $<HTMLInputElement>("#title");
titleBox.addEventListener("input", () => put({ title: titleBox.value }, "title"));
const wordsBox = $<HTMLInputElement>("#words");
wordsBox.addEventListener("input", () => put({ words: wordsBox.value }, "words"));
const limitBox = $<HTMLInputElement>("#limit");
limitBox.addEventListener("input", () => {
  const value = Number(limitBox.value.replace(",", "."));
  if (value >= 0.1 && value <= 500) put({ limit: Math.round(value * 1000) }, "limit");
});
const limits = [...document.querySelectorAll<HTMLButtonElement>("#limits button")];
limits.forEach((one) => one.addEventListener("click", () => put({ limit: Number(one.value) })));
document.querySelectorAll<HTMLButtonElement>("#kinds button").forEach((one) => one.addEventListener("click", () => {
  const id = crypto.randomUUID();
  put({ papers: [...state.papers, { id, name: one.value, files: [], pair: one.dataset.pair === "true" }] });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const { root } = cards.get(id) ?? {};
    root?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (!one.value) root?.querySelector<HTMLInputElement>(".paper-name")?.focus();
  }));
}));
const outSeg = bindSeg("out", (value) => put({ out: value as Out }));
const paperSeg = bindSeg("paper", (value) => put({ paper: value as State["paper"] }));
const setCover = bindToggle("cover", (on) => put({ cover: on }));
const setNumbers = bindToggle("numbers", (on) => put({ numbers: on }));
const setStamp = bindToggle("stamp", (on) => put({ stamp: on }));

const main = $<HTMLButtonElement>("#export");
function draw() {
  const { papers, out, paper, limit, cover, numbers, stamp, title, words } = state;
  const wanted = papers.map(cardOf);
  if (wanted.length !== list.children.length || wanted.some((card, at) => list.children[at] !== card)) {
    const focus = document.activeElement as HTMLElement | null;
    list.replaceChildren(...wanted);
    if (focus && list.contains(focus)) focus.focus();
  }
  for (const id of cards.keys()) if (!papers.some((one) => one.id === id)) cards.delete(id);
  $("#start").hidden = papers.length > 0;
  $("#add-more").hidden = !papers.length;
  for (const [box, value] of [[titleBox, title], [wordsBox, words]] as const) if (box.value !== value) box.value = value;
  wordsBox.placeholder = wordsOf({ ...state, words: "" });
  if (document.activeElement !== limitBox) limitBox.value = limit ? String(limit / 1000) : "";
  limits.forEach((one) => one.setAttribute("aria-pressed", String(Number(one.value) === limit)));
  outSeg.set(out);
  paperSeg.set(paper);
  setCover(cover);
  setNumbers(numbers);
  setStamp(stamp);
  $("#cover-row").hidden = out !== "one";
  $("#words-box").hidden = !stamp;

  const some = full();
  const missing = papers.filter((one) => !one.files.length).length;
  const locked = papers.some((one) => one.files.some((piece) => fileOf(piece).state === "locked"));
  const sum = $("#sum");
  const note = $("#sum-note");
  sum.hidden = !some.length;
  const sign = some.length ? signOf() : "";
  const fresh = result?.sign === sign ? result : null;
  note.textContent = "";
  sum.dataset.state = "";
  if (opening()) sum.textContent = t("Abriendo…");
  else if (fresh) {
    const sizes = fresh.made.map(({ blob }) => blob.size);
    const most = Math.max(...sizes);
    const fits = fresh.made.every((one) => one.fits);
    sum.dataset.state = !limit ? "" : fits ? "ok" : "bad";
    sum.replaceChildren(el("strong", {}, bytes(sizes.length > 1 ? most : sizes[0])), ` · ${count(fresh.pages, "{0} página", "{0} páginas")}`, ...(sizes.length > 1 ? [` · ${t("el más pesado de {0}", sizes.length)}`] : []));
    note.textContent = !limit ? "" : fits ? (sizes.length > 1 ? t("Cada archivo cabe en {0}.", bytes(limit * 1000)) : t("Cabe en {0}.", bytes(limit * 1000))) : t("No se pudo bajar más sin volverlo ilegible. Quita hojas o divídelo en un archivo por documento.");
  } else if (failed === sign && !running) sum.textContent = t("No se pudo preparar. Intenta quitar el último archivo.");
  else sum.textContent = running ? t("Preparando… {0} %", Math.round(running.share * 100)) : t("Preparando…");
  const lack = $("#missing");
  lack.hidden = !missing && !locked;
  lack.textContent = locked ? t("Un PDF pide contraseña. Escríbela para incluirlo.") : count(missing, "Falta agregar {0} documento.", "Falta agregar {0} documentos.");
  if (!main.dataset.state) {
    main.disabled = !some.length || opening();
    $("span", main).textContent = out === "each" && some.length > 1 ? t("Descargar {0} archivos", some.length) : t("Descargar PDF");
  }
}
main.addEventListener("click", () => void work(main, t("Listo"), async () => {
  saving = true;
  try {
    const { made, names } = await make();
    const digits = String(names.length).length;
    await saveAll(made.map(({ blob }, at) => {
      const base = cleanName(names[at], t("documento"));
      const name = names.length > 1 ? `${String(at + 1).padStart(digits, "0")} ${base}` : base;
      return { name: `${name}.pdf`, blob };
    }), `${cleanName(titleOf(), t("Expediente"))}.zip`);
    saved = true;
  } finally {
    saving = false;
  }
}));
main.addEventListener("settled", changed);
addEventListener("beforeunload", (event) => {
  if (!saved) event.preventDefault();
});
takeFiles((list) => add(list));
draw();
