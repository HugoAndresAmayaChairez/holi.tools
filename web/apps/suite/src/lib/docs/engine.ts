/** Typesets documents in a worker. The engine is downloaded once, the first time it is needed. */
export interface Job {
  /** Name of the file in `designs/`. */
  design: string;
  /** Names of the files in `public/fonts/docs/`. */
  fonts: string[];
  data: { size: number } & Record<string, unknown>;
  pictures: { name: string; blob: Blob }[];
  /** Adjust space and size to fill the page, or to save one. */
  fit: boolean;
}
/** One SVG per page. */
export type Drawn = string[];
export type Request = { id: number; kind: "draw" | "pdf"; job: Job };
export type Reply = { progress: number } | { id: number; done: Drawn | Uint8Array } | { id: number; failed: string };

let worker: Worker | null = null;
let last = 0;
let progress = (_: number) => {};
const waiting = new Map<number, { done(value: unknown): void; fail(error: Error): void }>();

function stop(): void {
  worker?.terminate();
  worker = null;
  waiting.forEach((one) => one.fail(new Error("Stopped")));
  waiting.clear();
}
function ask<T>(kind: Request["kind"], job: Job): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL("./docs.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if ("progress" in data) return progress(data.progress);
      const one = waiting.get(data.id);
      waiting.delete(data.id);
      if ("failed" in data) {
        one?.fail(new Error(data.failed));
        // After a crash the engine cannot be trusted; the next request starts a new one.
        if (/unreachable|memory|recursi/i.test(data.failed)) stop();
      } else one?.done(data.done);
    };
    worker.onerror = (event) => {
      console.error(event.message);
      stop();
    };
  }
  const id = ++last;
  return new Promise((done, fail) => {
    waiting.set(id, { done: done as (value: unknown) => void, fail });
    worker!.postMessage({ id, kind, job } satisfies Request);
  });
}
export const onProgress = (tell: (share: number) => void): void => void (progress = tell);
export const draw = (job: Job): Promise<Drawn> => ask("draw", job);
export const toPdf = async (job: Job): Promise<Blob> => new Blob([(await ask<Uint8Array>("pdf", job)) as BlobPart], { type: "application/pdf" });
