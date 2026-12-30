import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

/** Pages as pixels, drawn by PDF.js. It loads the first time a file is opened. */
type Library = typeof import("pdfjs-dist");
let library: Promise<{ lib: Library; worker: InstanceType<Library["PDFWorker"]>; parts: object }> | null = null;

function load() {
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

async function withPage<T>(file: Viewable, index: number, run: (page: PDFPageProxy) => Promise<T>): Promise<T> {
  let entry = open.get(file.id);
  if (!entry) {
    const task = load().then(async ({ lib, worker, parts }) =>
      lib.getDocument({
        data: new Uint8Array(await file.blob.arrayBuffer()), password: file.password, worker, verbosity: 0,
        BinaryDataFactory: parts, useWorkerFetch: false, cMapUrl: "cmaps/", standardFontDataUrl: "fonts/", wasmUrl: "wasm/",
      }));
    entry = { task, doc: task.then((made) => made.promise), busy: 0 };
    entry.doc.catch(() => open.delete(file.id));
  }
  open.delete(file.id);
  open.set(file.id, entry);
  entry.busy++;
  try {
    const page = await (await entry.doc).getPage(index + 1);
    try {
      return await run(page);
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

export function drawPage(file: Viewable, index: number, turn: number, fit: { width: number; height: number }, stale = () => false): Promise<HTMLCanvasElement | null> {
  return withPage(file, index, async (page) => {
    if (stale()) return null;
    const rotation = page.rotate + turn;
    const plain = page.getViewport({ scale: 1, rotation });
    const scale = Math.min(fit.width / plain.width, fit.height / plain.height, Math.sqrt(AREA / (plain.width * plain.height)));
    const viewport = page.getViewport({ scale, rotation });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    await page.render({ canvas, viewport, background: "#fff" }).promise;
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
