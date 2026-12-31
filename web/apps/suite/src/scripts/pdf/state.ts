import { closePdf, newSource, openPdf, PdfTrouble, photoPage } from "../../lib/pdf/engine";
import { DEFAULTS, type Item, type Mark, type Paper, type Settings } from "../../lib/pdf/plan";
import { forget, type Viewable } from "../../lib/pdf/view";
import { isHeic } from "../../lib/image/heic";
import { t } from "../../lib/i18n";
import { History, store, toast } from "../ui";
import { dropArts } from "./arts";

export type Mode = "organize" | "photos" | "split" | "compress" | "sign" | "lock" | "bank" | "hide" | "jpg" | "number" | "water" | "read" | "word";
/** Sections that work on one page at a time. */
const LONE = new Set<Mode>(["sign", "hide", "number", "water", "read"]);
export const lone = (): boolean => LONE.has(app.mode);

export interface Doc {
  id: number;
  name: string;
  size: number;
  file: File;
  kind: "pdf" | "photo";
  color: string;
  state: "opening" | "ready" | "locked" | "bad";
  /** What the engine and the viewer read; a photo becomes a PDF of its own. */
  pdf: Blob;
  password?: string;
  pages: number;
  wasLocked: boolean;
  signed: boolean;
  /** Grows when a photo is laid out again, so its pictures are drawn again. */
  version: number;
}
export interface State {
  items: Item[];
  settings: Settings;
}

const COLORS = ["#0f7a3d", "#4b3fd0", "#e8442e", "#0b63b5", "#c2418a", "#a86a00", "#17777a", "#6b6577"];
const PAPER = "holi.pdf.paper";

export const docs = new Map<number, Doc>();
export const picked = new Set<string>();
export const app = {
  state: { items: [], settings: DEFAULTS } as State,
  mode: "organize" as Mode,
  /** Page open on its own, or the one the signing view shows. */
  at: "",
  /** A single page fills the stage. */
  alone: false,
  password: "",
  saved: true,
  paper: readPaper(),
};
function readPaper(): Paper {
  const from = store.read<Partial<Paper>>(PAPER) ?? {};
  return {
    size: ["photo", "letter", "legal", "a4"].includes(from.size as string) ? from.size! : "photo",
    margin: [0, 18, 42].includes(from.margin as number) ? from.margin! : 0,
  };
}

const watchers: (() => void)[] = [];
export const onChange = (run: () => void) => watchers.push(run);
let due = 0;
/** Draw once per frame, however many things changed. */
export function changed(): void {
  due ||= requestAnimationFrame(() => {
    due = 0;
    watchers.forEach((run) => run());
  });
}

function settle() {
  const { items } = app.state;
  const alive = new Set(items.map((item) => item.id));
  picked.forEach((id) => alive.has(id) || picked.delete(id));
  if (!alive.has(app.at)) {
    app.at = items[0]?.id ?? "";
    app.alone = lone();
  }
  app.saved = !items.length;
  clearTimeout(sweeping);
  sweeping = window.setTimeout(sweep, 6000);
}
let sweeping = 0;
/** Files without pages rest: only the original stays, in case Undo brings them back. */
const resting = new Set<number>();
function sweep() {
  const states = history.all();
  const reachable = new Set(states.flatMap(({ items }) => items.map((item) => item.source)));
  const now = new Set(app.state.items.map((item) => item.source));
  for (const doc of [...docs.values()]) {
    if (doc.state !== "ready") continue;
    if (now.has(doc.id)) resting.delete(doc.id);
    else if (!reachable.has(doc.id)) discard(doc);
    else if (!resting.has(doc.id)) {
      resting.add(doc.id);
      forget(viewOf(doc).id);
      void closePdf(doc.id).catch(() => undefined);
      doc.version++;
    }
  }
  dropArts(new Set(states.flatMap(({ items, settings }) => [settings.water?.art ?? "", ...items.flatMap((item) => item.marks.map((mark) => mark.art))])));
}
function discard(doc: Doc) {
  docs.delete(doc.id);
  resting.delete(doc.id);
  forget(viewOf(doc).id);
  void closePdf(doc.id).catch(() => undefined);
}
const history = new History(app.state, (value) => {
  app.state = value;
  settle();
  changed();
});
export function put(change: Partial<State>, key = ""): void {
  app.state = { ...app.state, ...change };
  settle();
  history.put(app.state, key);
  changed();
}
export const set = (change: Partial<Settings>, key = "") => put({ settings: { ...app.state.settings, ...change } }, key);
export function editItems(ids: Iterable<string>, edit: (item: Item) => Item, key = ""): void {
  const chosen = new Set(ids);
  put({ items: app.state.items.map((item) => (chosen.has(item.id) ? edit(item) : item)) }, key);
}
export const setMarks = (id: string, marks: Mark[], key = "") => editItems([id], (item) => ({ ...item, marks }), key);
export const itemOf = (id: string) => app.state.items.find((item) => item.id === id);
export const viewOf = (doc: Doc): Viewable => ({ id: `${doc.id}.${doc.version}`, blob: doc.pdf, password: doc.password });

/** Files that some page still uses. */
export const used = (): Doc[] => {
  const ids = new Set(app.state.items.map((item) => item.source));
  return [...docs.values()].filter((doc) => ids.has(doc.id));
};

/* ---------- opening ---------- */
const looksPdf = async (file: File) =>
  file.type === "application/pdf" || /\.pdf$/i.test(file.name) || (await file.slice(0, 1024).text()).includes("%PDF-");
const looksPhoto = async (file: File) => (file.type.startsWith("image/") && file.type !== "image/svg+xml") || (await isHeic(file));

/** Files on their way in or photos being laid out: what is on screen is not the whole document yet. */
export const busy = (): boolean => arriving > 0 || laying > 0 || [...docs.values()].some((doc) => doc.state === "opening");
let arriving = 0;
let adding: Promise<void> = Promise.resolve();
export function add(files: File[]): void {
  // In order, so pages arrive as the files were chosen.
  arriving++;
  changed();
  adding = adding.then(() => take(files)).catch((error) => console.error(error)).finally(() => {
    arriving--;
    changed();
  });
}
async function take(files: File[]) {
  const fresh: Doc[] = [];
  let left = 0;
  for (const file of files) {
    const kind = (await looksPdf(file)) ? "pdf" : (await looksPhoto(file)) ? "photo" : null;
    if (!kind) {
      left++;
      continue;
    }
    const id = newSource();
    const doc: Doc = {
      id, name: file.name, size: file.size, file, kind, color: COLORS[(id - 1) % COLORS.length],
      state: "opening", pdf: file, pages: 0, wasLocked: false, signed: false, version: 0,
    };
    docs.set(id, doc);
    fresh.push(doc);
  }
  if (left) toast(fresh.length ? t("Dejamos fuera los archivos que no son PDF ni fotos") : t("Elige archivos PDF o fotos"));
  changed();
  for (const doc of fresh) await load(doc);
}
async function load(doc: Doc): Promise<void> {
  try {
    if (doc.kind === "photo") {
      // The sheet may change while the photo is being laid out.
      for (let paper: Paper | null = null; paper !== app.paper; ) {
        paper = app.paper;
        doc.pdf = await photoPage(doc.file, paper);
      }
      doc.pages = 1;
    } else {
      const facts = await openPdf({ id: doc.id, blob: doc.pdf, password: doc.password });
      doc.pages = facts.pages;
      doc.wasLocked = facts.wasLocked && !!doc.password;
      doc.signed = facts.signed;
    }
    // It may have been taken off the list meanwhile.
    if (!docs.has(doc.id)) return void closePdf(doc.id);
    doc.state = "ready";
    const items = Array.from({ length: doc.pages }, (_, page): Item => ({ id: crypto.randomUUID(), source: doc.id, page, turn: 0, marks: [], cut: page === 0 }));
    // A file that waited for its password goes back to its place among the others.
    const order = [...docs.keys()];
    const later = new Set(order.slice(order.indexOf(doc.id) + 1));
    const before = app.state.items.findIndex((item) => later.has(item.source));
    const at = before < 0 ? app.state.items.length : before;
    const all = [...app.state.items.slice(0, at), ...items, ...app.state.items.slice(at).map((item, index) => (index ? item : { ...item, cut: true }))];
    put({ items: all.map((item, index) => (index || !item.cut ? item : { ...item, cut: false })) });
  } catch (error) {
    const why = error instanceof PdfTrouble ? error.why : "broken";
    doc.state = why === "locked" || why === "password" ? "locked" : "bad";
    if (doc.state === "bad") {
      toast(why === "memory" ? t("No alcanzó la memoria para abrir «{0}»", doc.name) : t("«{0}» está dañado y no pudimos abrirlo", doc.name));
    }
    changed();
  }
}
/** True when the password opens it. */
export async function unlock(doc: Doc, password: string): Promise<boolean> {
  doc.password = password;
  doc.state = "opening";
  await load(doc);
  return (doc.state as Doc["state"]) !== "locked";
}

export function removeDoc(doc: Doc): void {
  const { items } = app.state;
  const kept = items.filter((item) => item.source !== doc.id);
  if (kept.length < items.length) {
    // The file stays open so that Undo can bring its pages back.
    put({ items: kept });
    toast(t("Quitamos «{0}»", doc.name), { name: t("Deshacer"), run: () => history.undo() });
    return;
  }
  discard(doc);
  changed();
}

/* ---------- photos ---------- */
let laying = 0;
let sheet = 0;
export async function setPaper(change: Partial<Paper>): Promise<void> {
  app.paper = { ...app.paper, ...change };
  store.write(PAPER, app.paper);
  const turn = ++sheet;
  laying++;
  changed();
  await layAgain(() => turn === sheet).finally(() => laying--);
  changed();
}
async function layAgain(current: () => boolean): Promise<void> {
  for (const doc of docs.values()) {
    if (doc.kind !== "photo" || doc.state !== "ready") continue;
    try {
      const pdf = await photoPage(doc.file, app.paper);
      if (!current()) return;
      forget(viewOf(doc).id);
      await closePdf(doc.id);
      doc.pdf = pdf;
      doc.version++;
      app.saved = false;
    } catch (error) {
      console.error(error);
    }
    changed();
  }
}
