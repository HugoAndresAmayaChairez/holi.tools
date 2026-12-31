import { canvasPen, faces, loadFonts, stamp, type } from "../chat/ink";
import { Pdf, type Pixels } from "../chat/pdf";
import { loose, openZip, type Entry as Packed } from "../chat/zip";
import { openPhoto } from "../image/open";
import { zipBlobs } from "../video/zip";
import initCodes, { qr_paths } from "@holi/wasm-qr-paths";
import { arrange, counts, flowOf, peopleOf, pesos, sign, taxSum, title, type Entry, type Notice, type Person, type Side, type Source, type Status } from "./books";
import { checkUrl, readInvoice, readMetadata, type Kind } from "./cfdi";
import { excelOf } from "./excel";
import { nameFiles, type Naming } from "./names";
import { draw, type Code, type Look, type Sheets } from "./page";
import { parseXml, readText, type Node } from "./xml";

/** What the list shows of one invoice. Money in cents of pesos, credit notes in negative. */
export interface Row {
  id: number;
  side: Side;
  kind: Kind;
  date: string;
  title: string;
  who: string;
  rfc: string;
  uuid: string;
  concept: string;
  currency: string;
  /** In its own currency. */
  total: number;
  counts: boolean;
  pesos: number;
  vat: number;
  owed: number;
  state: Entry["state"];
  status: Entry["status"];
  notices: Notice[];
  url: string;
}
export interface Pile {
  me: string;
  people: Person[];
  rows: Row[];
  repeated: number;
  /** Files that look like an invoice and could not be read. */
  broken: string[];
  /** Files that are something else. */
  others: number;
  added: number;
  /** Invoices in the SAT's own list, or 0 without it. */
  listed: number;
  /** Payments whose VAT cannot be known. */
  missed: number;
}
export interface Style {
  color: string;
  paper: Look["paper"];
}
export type Ask =
  | { kind: "open"; files: File[] }
  | { kind: "clear" }
  | { kind: "me"; rfc: string }
  | { kind: "logo"; file: Blob | null }
  | { kind: "page"; id: number; page: number; width: number; style: Style }
  | { kind: "excel"; ids: number[] }
  | { kind: "pdf"; ids: number[]; style: Style; naming: Naming; single: boolean; xml: boolean }
  | { kind: "stop" };
export interface Answers {
  open: Pile;
  clear: null;
  me: Pile;
  logo: null;
  page: { image: ImageBitmap; pages: number; width: number; height: number } | null;
  excel: Blob;
  pdf: Blob | null;
  stop: null;
}

/* ---------- the pile ---------- */
interface Raw extends Source {
  packed: Packed;
  url: string;
}
let raws: Raw[] = [];
let entries: Entry[] = [];
let repeated: Source[] = [];
let status: Status = new Map();
let me = "";
let chosen = false;
let last = 0;
/** Changes when a download starts or is stopped. */
let round = 0;
const LARGE = 30_000_000;

async function open(files: File[]): Promise<Pile> {
  const broken: string[] = [];
  let others = 0;
  let added = 0;
  let seen = 0;
  const one = async (packed: Packed, early?: Promise<Uint8Array>): Promise<void> => {
    if (++seen % 40 === 0) postMessage({ read: seen });
    const isXml = /\.xml$/i.test(packed.name);
    if (!isXml && !/\.txt$/i.test(packed.name)) {
      others++;
      return;
    }
    try {
      if (packed.size > LARGE) throw new Error("Too large");
      const text = readText(await (early ?? packed.bytes()));
      if (!isXml) {
        const list = readMetadata(text);
        if (!list) others++;
        list?.forEach((value, uuid) => status.set(uuid, value));
        return;
      }
      const root = parseXml(text);
      const invoice = readInvoice(root);
      if (!invoice) {
        others++;
        return;
      }
      raws.push({ id: ++last, file: packed.name, invoice, packed, url: checkUrl(root) });
      added++;
    } catch (error) {
      console.warn(packed.name, error);
      broken.push(packed.name);
    }
  };
  // The SAT's download is often a ZIP inside the ZIP that someone else made.
  const unpack = async (blob: Blob, name: string, depth: number): Promise<void> => {
    let inside: Packed[];
    try {
      inside = await openZip(blob);
    } catch (error) {
      console.warn(name, error);
      broken.push(name);
      return;
    }
    // Small files wait more than they work, so they are unpacked a few at a time.
    const early = new Map<Packed, Promise<Uint8Array>>();
    for (const [at, packed] of inside.entries()) {
      if (at % 64 === 0) {
        early.clear();
        for (const next of inside.slice(at, at + 64)) {
          if (!/\.xml$/i.test(next.name) || next.size > 1_000_000) continue;
          const bytes = next.bytes();
          // Whoever waits for it hears about the problem.
          bytes.catch(() => {});
          early.set(next, bytes);
        }
      }
      if (/\.zip$/i.test(packed.name) && depth < 3) await unpack(new Blob([(await packed.bytes()) as BlobPart]), packed.name, depth + 1);
      else await one(packed, early.get(packed));
    }
  };
  for (const file of files) {
    const magic = new DataView(await file.slice(0, 4).arrayBuffer());
    if (magic.byteLength === 4 && magic.getUint32(0) === 0x504b0304 && !/\.(xlsx|docx|pptx)$/i.test(file.name)) await unpack(file, file.name, 0);
    else await one(loose(file));
  }
  if (!chosen) me = peopleOf(raws.map((raw) => raw.invoice))[0]?.rfc ?? "";
  return { ...pile(), broken, others, added };
}

function pile(): Pile {
  ({ entries, repeated } = arrange(raws, me, status));
  const urls = new Map(raws.map((raw) => [raw.id, raw.url]));
  const rows = entries.map((entry): Row => {
    const { invoice, side } = entry;
    const other = side === "out" ? invoice.to : invoice.from;
    const turn = (amount: number) => sign(invoice.kind) * (pesos(amount, invoice.rate) ?? 0);
    // A payment has no total of its own: it shows the money that moved.
    const paid = invoice.payments.reduce((all, one) => all + one.amount, 0);
    return {
      id: entry.id,
      side,
      kind: invoice.kind,
      date: invoice.date,
      title: title(invoice),
      who: other.name || other.rfc,
      rfc: other.rfc,
      uuid: invoice.uuid,
      concept: invoice.kind === "P" ? invoice.payments.flatMap((one) => one.docs.map((doc) => [doc.series, doc.folio].filter(Boolean).join(" ") || doc.uuid.slice(0, 8))).join(", ") : invoice.lines.map((line) => line.text).join(", ").slice(0, 200),
      currency: invoice.kind === "P" ? (invoice.payments[0]?.currency ?? "MXN") : invoice.currency,
      total: invoice.kind === "P" ? paid : sign(invoice.kind) * invoice.total,
      counts: counts(entry),
      pesos: turn(invoice.total),
      vat: turn(taxSum(invoice, "IVA", false)),
      owed: side !== "none" && entry.owed ? (pesos(entry.owed, invoice.rate) ?? 0) : 0,
      state: entry.state,
      status: entry.status,
      notices: entry.notices,
      url: urls.get(entry.id) ?? "",
    };
  });
  return { me, people: peopleOf(raws.map((raw) => raw.invoice)), rows, repeated: repeated.length, broken: [], others: 0, added: 0, listed: status.size, missed: flowOf(entries).missed };
}

/* ---------- pages ---------- */
let logo: { image: ImageBitmap; pixels: Pixels } | null = null;
async function setLogo(file: Blob | null): Promise<null> {
  const old = logo;
  logo = null;
  if (file) {
    const whole = await openPhoto(file);
    // 600 dots across cover its 120 points at print quality.
    const scale = Math.min(1, 600 / whole.width, 300 / whole.height);
    const [width, height] = [Math.max(1, Math.round(whole.width * scale)), Math.max(1, Math.round(whole.height * scale))];
    const pen = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(whole, 0, 0, width, height);
    whole.close();
    const pixels = pen.getImageData(0, 0, width, height);
    logo = { image: await createImageBitmap(pixels), pixels: { rgba: pixels.data, width, height } };
  }
  old?.image.close();
  return null;
}

let units: Record<string, string> | undefined;
const readUnits = async () => (units ??= (await import("./units.json")).default);
let codesReady: Promise<unknown> | null = null;
async function prepare(): Promise<void> {
  codesReady ??= initCodes();
  await Promise.all([loadFonts(), codesReady, readUnits()]);
}
function code(text: string): Code {
  const made = qr_paths(text, "M", "square", "square", "square", 0);
  const { size, body } = made;
  made.free();
  const runs: Code["runs"] = [];
  const put = (x: number, y: number, width: number) => {
    const before = runs.at(-1);
    if (before && before[1] === y && before[0] + before[2] === x) before[2] += width;
    else runs.push([x, y, width]);
  };
  for (const [, x, y] of body.matchAll(/M(\d+),(\d+)h1/g)) put(Number(x), Number(y), 1);
  for (const [x, y] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    put(x, y, 7);
    for (let n = 1; n < 6; n++) {
      put(x, y + n, 1);
      if (n > 1 && n < 5) put(x + 2, y + n, 3);
      put(x + 6, y + n, 1);
    }
    put(x, y + 6, 7);
  }
  return { size, runs };
}
async function rootOf(id: number): Promise<{ raw: Raw; root: Node } | null> {
  const raw = raws.find((one) => one.id === id);
  return raw ? { raw, root: parseXml(readText(await raw.packed.bytes())) } : null;
}
const byId = () => new Map(entries.map((entry) => [entry.id, entry]));
function lay(root: Node, entry: Entry, style: Style): Sheets {
  // Someone else's invoice never carries your logo.
  const mine = entry.side === "out" && logo;
  const mark = entry.state === "cancelled" ? "CANCELADA" : entry.state === "replaced" ? "SUSTITUIDA POR OTRO CFDI" : undefined;
  return draw(root, entry.invoice, { ...style, logo: mine ? { width: mine.pixels.width, height: mine.pixels.height } : null, mark }, { type, code, units: units! });
}

/** The invoice in the window, so turning its pages does not read it again. */
let shown: { id: number; key: string; sheets: Sheets } | null = null;
async function page({ id, page: at, width, style }: Extract<Ask, { kind: "page" }>): Promise<Answers["page"]> {
  await prepare();
  const entry = byId().get(id);
  if (!entry) return null;
  const key = `${id} ${me} ${entry.state} ${style.color} ${style.paper} ${logo ? logo.image.width : 0}`;
  if (shown?.key !== key) {
    const found = await rootOf(id);
    if (!found) return null;
    shown = { id, key, sheets: lay(found.root, entry, style) };
  }
  const { sheets } = shown;
  const ops = sheets.pages[at];
  if (!ops) return null;
  const scale = width / sheets.width;
  const canvas = new OffscreenCanvas(Math.round(width), Math.round(sheets.height * scale));
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.scale(scale, scale);
  const brush = canvasPen(pen, new Map([["logo", logo?.image ?? null]]));
  for (const op of ops) op(brush);
  return { image: canvas.transferToImageBitmap(), pages: sheets.pages.length, width: sheets.width, height: sheets.height };
}

function write(pdf: Pdf, sheets: Sheets): void {
  if (logo && !pdf.has("logo")) pdf.image("logo", logo.pixels);
  for (const ops of sheets.pages) pdf.page(sheets.width, sheets.height, (pen) => ops.forEach((op) => op(pen)));
}
async function build({ ids, style, naming, single, xml }: Extract<Ask, { kind: "pdf" }>): Promise<Blob | null> {
  await prepare();
  const mine = ++round;
  const all = byId();
  const list = ids.flatMap((id) => all.get(id) ?? []);
  const names = nameFiles(list, naming);
  const files: { name: string; blob: Blob }[] = [];
  const book = single ? new Pdf(faces, stamp) : null;
  let told = 0;
  for (const [at, entry] of list.entries()) {
    const found = await rootOf(entry.id);
    if (mine !== round) return null;
    if (!found) continue;
    const { invoice } = entry;
    const sheets = lay(found.root, entry, style);
    const heading = `${title(invoice)} ${invoice.from.name || invoice.from.rfc}`;
    if (book) {
      book.mark(heading);
      write(book, sheets);
    } else {
      const pdf = new Pdf(faces, stamp);
      write(pdf, sheets);
      files.push({ name: `${names[at]}.pdf`, blob: pdf.finish(heading, "es") });
      if (xml) files.push({ name: `${names[at]}.xml`, blob: new Blob([(await found.raw.packed.bytes()) as BlobPart], { type: "text/xml" }) });
    }
    if (performance.now() - told > 80) {
      told = performance.now();
      postMessage({ progress: (at + 1) / list.length });
      // Let "Stop" in.
      await new Promise((resolve) => setTimeout(resolve));
      if (mine !== round) return null;
    }
  }
  if (book) return book.finish("Facturas", "es");
  return files.length === 1 ? files[0].blob : zipBlobs(files);
}

async function excel(ids: number[]): Promise<Blob> {
  const units = await readUnits();
  const wanted = new Set(ids);
  const links = new Map(raws.map((raw) => [raw.id, raw.url]));
  const whole = wanted.size === entries.length;
  const bytes = excelOf(entries, whole ? { repeated, links, units } : { links, units, only: wanted });
  return new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

const reply = async (ask: Ask): Promise<Answers[Ask["kind"]]> => {
  switch (ask.kind) {
    case "open": return open(ask.files);
    case "me":
      me = ask.rfc;
      chosen = true;
      return pile();
    case "clear":
      round++;
      raws = [];
      entries = [];
      repeated = [];
      status = new Map();
      shown = null;
      chosen = false;
      return null;
    case "logo": return setLogo(ask.file);
    case "page": return page(ask);
    case "excel": return excel(ask.ids);
    case "pdf": return build(ask);
    case "stop":
      round++;
      return null;
  }
};
self.onmessage = async ({ data: { id, ask } }: MessageEvent<{ id: number; ask: Ask }>) => {
  try {
    const found = await reply(ask);
    const image = found && "image" in found ? [found.image] : [];
    postMessage({ id, answer: found }, { transfer: image });
  } catch (error) {
    console.error(error);
    postMessage({ id, failed: error instanceof Error ? error.message : String(error) });
  }
};
