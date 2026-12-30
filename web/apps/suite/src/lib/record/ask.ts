import type { Job, Note } from "./render.worker";

export class Failed extends Error {
  constructor(public why: "codec" | "other") {
    super(why);
  }
}
/** Run one job in its own worker. Stopping it ends the worker, so nothing is left running. */
export function ask(job: Job, heard: (note: Note) => void = () => {}, signal?: AbortSignal): Promise<Blob | undefined> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" });
    const end = (finish: () => void) => {
      worker.terminate();
      finish();
    };
    signal?.addEventListener("abort", () => end(() => reject(signal.reason)), { once: true });
    worker.onmessage = ({ data }: MessageEvent<Note>) => {
      if (data.is === "done") end(() => resolve(data.blob));
      else if (data.is === "failed") end(() => reject(new Failed(data.why)));
      else heard(data);
    };
    worker.onerror = (event) => end(() => reject(new Error(event.message)));
    worker.postMessage(job);
  });
}
