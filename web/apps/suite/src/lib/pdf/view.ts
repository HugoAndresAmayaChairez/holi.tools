import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { Word } from "./bank";

/** Pages as pixels, drawn by PDF.js. It loads the first time a file is opened. */
type Library = typeof import("pdfjs-dist");
let library: Promise<{ lib: Library; worker: InstanceType<Library["PDFWorker"]>; parts: object }> | null = null;

export function load() {
  library ??= (async () => {
    const [lib, { default: url }, { Parts }] = await Promise.all([
      // The "legacy" build also runs on browsers from a few years ago.
      // @ts-expect-error It has the same types as the main entry.
      import("pdfjs-dist/legacy/build/pdf.min.mjs") as Promise<Library>,
      import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
      import("./parts"),
    ]);
    lib.GlobalWorkerOptions.workerSrc = url;
    return { lib, worker: lib.PDFWorker.create({ name: "holi-pdf" }), parts: Parts };
  })().catch((error) => {
    library = null;
    throw error;
  });
  return library;
}

export interface Viewable {
  id: string;
  blob: Blob;
  password?: string;
}
/** Files open for viewing, most recent last. A photo is a file each, so only a few stay. */
const open = new Map<string, { task: Promise<PDFDocumentLoadingTask>; doc: Promise<PDFDocumentProxy>; busy: number }>();
const MOST = 6;

export async function withPage<T>(file: Viewable, index: number, run: (page: PDFPageProxy, doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  let entry = open.get(file.id);
  if (!entry) {
    const task = load().then(async ({ lib, worker, parts }) =>
      lib.getDocument({
        data: new Uint8Array(await file.blob.arrayBuffer()), password: file.password, worker, verbosity: 0, fontExtraProperties: true,
        BinaryDataFactory: parts, useWorkerFetch: false, cMapUrl: "cmaps/", standardFontDataUrl: "fonts/", wasmUrl: "wasm/",
      }));
    entry = { task, doc: task.then((made) => made.promise), busy: 0 };
    entry.doc.catch(() => open.delete(file.id));
  }
  open.delete(file.id);
  open.set(file.id, entry);
  entry.busy++;
  try {
    const doc = await entry.doc;
    const page = await doc.getPage(index + 1);
    try {
      return await run(page, doc);
    } finally {
      page.cleanup();
    }
  } finally {
    entry.busy--;
    for (const [id, old] of open) {
      if (open.size <= MOST) break;
      if (!old.busy) shut(id);
    }
  }
}
export function shut(id: string): void {
  const entry = open.get(id);
  open.delete(id);
  void entry?.task.then((task) => task.destroy()).catch(() => undefined);
}

export interface PageSize {
  width: number;
  height: number;
}
/** Size in points, as it is seen after `turn` more degrees. */
export const pageSize = (file: Viewable, index: number, turn: number): Promise<PageSize> =>
  withPage(file, index, async (page) => {
    const { width, height } = page.getViewport({ scale: 1, rotation: page.rotate + turn });
    return { width, height };
  });

/** Phones refuse canvases larger than this. */
const AREA = 16e6;

/** `textless` leaves out the letters, for the pictures under them. */
export function drawPage(file: Viewable, index: number, turn: number, fit: { width: number; height: number }, stale = () => false, textless = false): Promise<HTMLCanvasElement | null> {
  return withPage(file, index, async (page) => {
    if (stale()) return null;
    const rotation = page.rotate + turn;
    const plain = page.getViewport({ scale: 1, rotation });
    const scale = Math.min(fit.width / plain.width, fit.height / plain.height, Math.sqrt(AREA / (plain.width * plain.height)));
    const viewport = page.getViewport({ scale, rotation });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const { OPS } = (await load()).lib;
    const letters = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
    const operationsFilter = textless ? (at: number, list: { fnArray: number[] }) => !letters.has(list.fnArray[at]) : undefined;
    await page.render({ canvas, viewport, background: "#fff", ...(operationsFilter && { operationsFilter }) } as Parameters<typeof page.render>[0]).promise;
    return stale() ? null : canvas;
  });
}

/* ---------- small pictures of pages ---------- */
const thumbs = new Map<string, Promise<string>>();
const line: (() => Promise<void>)[] = [];
let running = 0;
function pump() {
  while (running < 2 && line.length) {
    running++;
    // Last asked, first drawn: what is on screen now matters most.
    void line.pop()!().finally(() => {
      running--;
      pump();
    });
  }
}
export function thumbOf(file: Viewable, index: number): Promise<string> {
  const key = `${file.id} ${index}`;
  const known = thumbs.get(key);
  if (known) return known;
  const made = new Promise<string>((resolve, reject) => {
    line.push(async () => {
      try {
        const canvas = await drawPage(file, index, 0, { width: 360, height: 360 });
        canvas!.toBlob((blob) => (blob ? resolve(URL.createObjectURL(blob)) : reject(new Error("thumbnail"))), "image/webp", 0.85);
      } catch (error) {
        thumbs.delete(key);
        reject(error);
      }
    });
    pump();
  });
  thumbs.set(key, made);
  return made;
}
export function forget(id: string): void {
  shut(id);
  for (const [key, made] of thumbs) {
    if (!key.startsWith(`${id} `)) continue;
    thumbs.delete(key);
    made.then(URL.revokeObjectURL, () => undefined);
  }
}

export const countPages = (file: Viewable): Promise<number> => withPage(file, 0, async (_, doc) => doc.numPages);

/** Every word with its place, page by page, as the page is seen. `first` counts from zero. */
export async function wordsOf(file: Viewable, pages: number, progress: (share: number) => void, first = 0): Promise<Word[][]> {
  const all: Word[][] = [];
  for (let index = first; index < first + pages; index++) {
    all.push(await withPage(file, index, async (page) => {
      const { transform: base } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const words: Word[] = [];
      let last: Word | null = null;
      for (const item of items) {
        if (!("str" in item) || !item.str.trim()) {
          if ("str" in item && item.str) last = null;
          continue;
        }
        const [a, b, c, d, e, f] = item.transform as number[];
        const across = base[0] * a + base[2] * b;
        const down = base[1] * a + base[3] * b;
        // Text on its side is never part of the table.
        if (Math.abs(down) > Math.abs(across)) continue;
        const size = Math.hypot(base[0] * c + base[2] * d, base[1] * c + base[3] * d) || item.height || 8;
        const x = base[0] * e + base[2] * f + base[4];
        const y = base[1] * e + base[3] * f + base[5];
        const step = item.width / item.str.length;
        for (const found of item.str.matchAll(/\S+/g)) {
          const word: Word = { text: found[0], x0: x + found.index * step, x1: x + (found.index + found[0].length) * step, y, size };
          // Some files place their letters one by one.
          if (last && !found.index && Math.abs(last.y - y) < 1 && word.x0 - last.x1 < size * 0.12 && word.x0 - last.x1 > size * -0.3) {
            last.text += word.text;
            last.x1 = word.x1;
          } else words.push((last = word));
        }
        if (/\s$/.test(item.str)) last = null;
      }
      return words;
    }));
    progress((index + 1 - first) / pages);
  }
  return all;
}

/** How many pages it has, and what someone wrote in its form, which is not part of the text. */
export async function formOf(file: Viewable): Promise<{ pages: number; fields: Word[][] }> {
  const pages = await withPage(file, 0, async () => (await open.get(file.id)!.doc).numPages);
  const fields: Word[][] = [];
  for (let index = 0; index < pages; index++) {
    fields.push(await withPage(file, index, async (page) => {
      const view = page.getViewport({ scale: 1 });
      const words: Word[] = [];
      for (const { subtype, fieldType, fieldValue, checkBox, radioButton, hidden, rect } of await page.getAnnotations()) {
        if (subtype !== "Widget" || hidden || !fieldValue) continue;
        const text = checkBox || radioButton ? (fieldValue === "Off" ? "" : "✓") : fieldType === "Sig" ? "" : [fieldValue].flat().join(", ");
        if (typeof text !== "string" || !text.trim()) continue;
        const [x0, y0] = view.convertToViewportPoint(rect[0], rect[1]);
        const [x1, y1] = view.convertToViewportPoint(rect[2], rect[3]);
        const [top, bottom] = [Math.min(y0, y1), Math.max(y0, y1)];
        text.split(/\r\n?|\n/).forEach((line, at) => {
          const size = Math.min(10, bottom - top);
          words.push({ text: line.trim(), x0: Math.min(x0, x1), x1: Math.max(x0, x1), y: Math.min(bottom, top + (bottom - top) * 0.75 + at * size * 1.2), size });
        });
      }
      return words.filter((word) => word.text);
    }));
  }
  return { pages, fields };
}
