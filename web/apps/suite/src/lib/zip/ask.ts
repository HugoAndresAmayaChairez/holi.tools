import type { Listing, Recipe, Trouble } from "./plan";

/** What the page asks the worker for. `files` are the parts of the archive, the first one first. */
export type Ask =
  | { do: "list"; files: File[]; password: string }
  | { do: "extract"; files: File[]; password: string; paths: string[] | null; size: number | null }
  | { do: "pack"; files: { path: string; file: File }[]; name: string; recipe: Recipe };
export interface Got {
  path: string;
  file: File;
}
export interface Extracted {
  files: Got[];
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
    const folder = await root.getDirectoryHandle(FOLDER, { create: true });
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
