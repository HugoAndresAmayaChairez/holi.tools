/** Where a file being received is kept: on disk when the browser can, in memory when it cannot. */
export interface Sink {
  /** Bytes already stored from an earlier attempt. */
  readonly start: number;
  write(at: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  finish(type: string): Promise<Blob>;
  drop(): Promise<void>;
}

/** Past this, a tab without disk access would run out of memory. */
export const MEMORY_LIMIT = 1_000_000_000;
export class NoRoom extends Error {}

let worker: Worker | null = null;
let calls = 0;
const waiting = new Map<number, { resolve(value: number): void; reject(error: Error): void }>();
function ask(job: Record<string, unknown>, move: Transferable[] = []): Promise<number> {
  if (!worker) {
    worker = new Worker(new URL("./store.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ call: number; value?: number; error?: string }>) => {
      const call = waiting.get(data.call);
      waiting.delete(data.call);
      if (data.error) call?.reject(data.error === "QuotaExceededError" ? new NoRoom() : new Error(data.error));
      else call?.resolve(data.value ?? 0);
    };
    worker.onerror = () => {
      for (const call of waiting.values()) call.reject(new Error("worker"));
      waiting.clear();
    };
  }
  const call = ++calls;
  return new Promise((resolve, reject) => {
    waiting.set(call, { resolve, reject });
    worker!.postMessage({ ...job, call }, move);
  });
}

async function room(size: number): Promise<void> {
  const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => null)) ?? {};
  if (quota !== undefined && usage !== undefined && quota - usage < size) throw new NoRoom();
}

export async function openSink(key: string, size: number): Promise<Sink> {
  try {
    const start = await ask({ op: "open", key, size });
    try {
      await room(size - start);
    } catch (error) {
      await ask({ op: "drop", key });
      throw error;
    }
    return {
      start,
      write: async (at, data) => void (await ask({ op: "write", key, at, data }, [data.buffer])),
      async finish(type) {
        await ask({ op: "close", key });
        const root = await navigator.storage.getDirectory();
        const file = await (await (await root.getDirectoryHandle("drop")).getFileHandle(key)).getFile();
        if (file.size !== size) throw new Error("size");
        return file.slice(0, file.size, type);
      },
      drop: async () => void (await ask({ op: "drop", key })),
    };
  } catch (error) {
    if (error instanceof NoRoom || size > MEMORY_LIMIT) throw new NoRoom();
    return memorySink();
  }
}
export function memorySink(): Sink {
  let parts: BlobPart[] = [];
  return {
    start: 0,
    write: async (_at, data) => void parts.push(data),
    finish: async (type) => new Blob(parts, { type }),
    drop: async () => void (parts = []),
  };
}
/** Forget files received on another day. */
export const sweep = (): void => void ask({ op: "sweep", key: "", before: Date.now() - 86_400_000 }).catch(() => undefined);
