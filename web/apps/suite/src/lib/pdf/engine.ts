import type { Ask, Made, MakeJob, Opened, SourceFile, Trouble } from "./pdf.worker";
import type { Paper } from "./plan";
import { LANG } from "../i18n";

export type { Art, Made, MakeJob, Opened, SourceFile, Trouble } from "./pdf.worker";

/** Why the engine could not do something. "stale" means a newer request took its place. */
export class PdfTrouble extends Error {
  constructor(public why: Trouble | "stale") {
    super(why);
  }
}
interface Waiting {
  resolve(value: unknown): void;
  reject(error: PdfTrouble): void;
  progress?(share: number): void;
}

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, Waiting>();

/** The worker opens the files again on its own if it has to start over. */
function restart(): void {
  worker?.terminate();
  worker = null;
  waiting.forEach((one) => one.reject(new PdfTrouble("memory")));
  waiting.clear();
}
function ask<T>(message: Ask, progress?: (share: number) => void): Promise<T> {
  if (!worker) {
    // The bundler needs to read each name as it is written.
    worker = LANG === "en"
      ? new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module", name: "en" })
      : new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module", name: "es" });
    worker.onmessage = ({ data }) => {
      const one = waiting.get(data.id);
      if (!one) return;
      if ("step" in data) return one.progress?.(data.step / data.steps);
      waiting.delete(data.id);
      if (!("trouble" in data)) return one.resolve(data.done);
      one.reject(new PdfTrouble(data.trouble));
      if (data.trouble === "memory") restart();
    };
    worker.onerror = (event) => {
      console.error(event.message);
      restart();
    };
  }
  const id = ++last;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (value: unknown) => void, reject, progress });
    worker!.postMessage({ id, ...message });
  });
}

let sources = 0;
export const newSource = (): number => ++sources;

export const openPdf = (file: SourceFile): Promise<Opened> => ask({ type: "open", file });
/** One photo as a one-page PDF. Any tool that ends in a PDF can use this and `makePdf`. */
/** `sheet` is an exact size in points, in place of the one the paper has. */
export const photoPage = (blob: Blob, paper: Paper, sheet?: readonly [number, number]): Promise<Blob> =>
  // The engine takes the short side first and lays the sheet the way the picture is.
  ask({ type: "photo", blob, paper, sheet: sheet && [Math.min(...sheet), Math.max(...sheet)] });
export const closePdf = (source: number): Promise<void> => ask({ type: "close", source });
export const makePdf = (job: MakeJob, progress?: (share: number) => void): Promise<Made[]> => ask({ type: "make", job }, progress);

/** Photos in order, one per page, as a single PDF. */
export async function photosToPdf(photos: Blob[], paper: Paper, progress?: (share: number) => void): Promise<Blob> {
  const files: SourceFile[] = [];
  for (const photo of photos) {
    files.push({ id: newSource(), blob: await photoPage(photo, paper) });
    progress?.((files.length / photos.length) * 0.8);
  }
  try {
    const group = Float32Array.from(files.flatMap((file) => [file.id, 0, 0, 0]));
    const [made] = await makePdf({ sources: files, groups: [group], arts: [], level: "none", target: 0 });
    return made.blob;
  } finally {
    files.forEach((file) => void closePdf(file.id));
  }
}
