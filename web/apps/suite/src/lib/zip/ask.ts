import type { Made } from "./engine";
import type { Listing, Recipe, Trouble } from "./plan";

/** What the page asks the worker for. `files` are the parts of the archive, the first one first. */
export type Ask =
  | { do: "list"; files: File[]; password: string }
  | { do: "extract"; files: File[]; password: string; paths: string[] | null; size: number | null }
  | { do: "pack"; files: Item[]; /** What the cuts are taken from. */ wholes?: Blob[]; name: string; recipe: Recipe };
/** A file to pack: one the person chose, or a cut of something already extracted. */
export type Item = { path: string } & ({ file: File } | { cut: Made; whole: number });
export interface Extracted {
  /** Everything that came out, one file after another. Making a File for each would take a while with thousands. */
  whole: Blob;
  files: Made[];
  /** Paths of what came out damaged. */
  bad: string[];
}
export type Answer = { listing: Listing } | Extracted;
export type Reply = { at: number } & ({ moved: { read: number; wrote: number } } | { answer: Answer } | { trouble: Trouble; missing?: string });

export class ArchiveError extends Error {
  constructor(readonly trouble: Trouble, readonly missing = "") {
    super(trouble);
  }
}

const TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", bmp: "image/bmp", heic: "image/heic",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
  mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", opus: "audio/ogg", wav: "audio/wav", flac: "audio/flac", aac: "audio/aac",
  pdf: "application/pdf", zip: "application/zip", txt: "text/plain", csv: "text/csv",
};
/** One file out of everything that came out, without copying it. */
export function cut(whole: Blob, { size, date, pieces }: Made, name: string): File {
  const parts: BlobPart[] = [];
  let at = 0;
  const blank = (to: number) => to > at && parts.push(new Uint8Array(to - at));
  for (const piece of pieces) {
    blank(piece.at);
    parts.push(whole.slice(piece.place, piece.place + piece.length));
    at = piece.at + piece.length;
  }
  blank(size);
  return new File(parts, name, { lastModified: date, type: TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "" });
}

/** Where big results wait in this browser's private disk, one folder for each open page. */
const FOLDER = "holi-zip";
const page = crypto.randomUUID();
let ready: Promise<void> | null = null;
/** Mark this page as alive and erase what closed pages left. */
function settle(): Promise<void> {
  return (ready ??= (async () => {
    if (!navigator.locks || !navigator.storage?.getDirectory) return;
    await new Promise<void>((held) => void navigator.locks.request(`${FOLDER}-${page}`, () => (held(), new Promise(() => undefined))).catch(() => held()));
    const alive = new Set((await navigator.locks.query()).held?.map(({ name }) => name));
    const root = await navigator.storage.getDirectory();
    const folder = (await root.getDirectoryHandle(FOLDER, { create: true })) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const old: string[] = [];
    for await (const name of folder.keys()) if (!alive.has(`${FOLDER}-${name}`)) old.push(name);
    for (const name of old) await folder.removeEntry(name, { recursive: true });
  })().catch((error) => console.error(error)));
}

/** One worker, one job at a time; stopping a job ends the worker. */
export class Zipper {
  private worker: Worker | null = null;
  private at = 0;
  private stopNow: (() => void) | null = null;
  private last: Promise<unknown> = Promise.resolve();

  ask(what: Extract<Ask, { do: "list" }>): Promise<{ listing: Listing }>;
  ask(what: Extract<Ask, { do: "extract" | "pack" }>, moved?: (read: number, wrote: number) => void): Promise<Extracted>;
  ask(what: Ask, moved?: (read: number, wrote: number) => void): Promise<Answer> {
    const turn = this.last.then(() => this.start(what, moved));
    this.last = turn.catch(() => undefined);
    return turn;
  }
  /** Stops what is running. Its promise fails with an AbortError. */
  stop(): void {
    this.stopNow?.();
  }
  private async start(what: Ask, moved?: (read: number, wrote: number) => void): Promise<Answer> {
    await settle();
    const worker = (this.worker ??= new Worker(new URL("./zip.worker.ts", import.meta.url), { type: "module" }));
    const at = ++this.at;
    return new Promise<Answer>((resolve, reject) => {
      const close = () => {
        worker.terminate();
        this.worker = null;
      };
      this.stopNow = () => {
        close();
        reject(new DOMException("Stopped", "AbortError"));
      };
      worker.onerror = (event) => {
        console.error(event.message);
        close();
        reject(new ArchiveError(/memory/i.test(event.message) ? "memory" : "unknown"));
      };
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.at !== at) return;
        if ("moved" in data) moved?.(data.moved.read, data.moved.wrote);
        else if ("answer" in data) resolve(data.answer);
        else reject(new ArchiveError(data.trouble, data.missing));
      };
      worker.postMessage({ at, page, what });
    }).finally(() => (this.stopNow = null));
  }
}
