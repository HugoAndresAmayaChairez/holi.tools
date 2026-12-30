/** Writes incoming files to the browser's private disk, so size is not limited by memory. */
interface SyncHandle {
  getSize(): number;
  truncate(size: number): void;
  write(data: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}
const handles = new Map<string, SyncHandle>();
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("drop", { create: true });

type Job =
  | { op: "open"; key: string; size: number }
  | { op: "write"; key: string; at: number; data: Uint8Array }
  | { op: "close" | "drop"; key: string }
  | { op: "sweep"; key: ""; before: number };

async function run(job: Job): Promise<number> {
  const handle = handles.get(job.key);
  if (job.op === "open") {
    if (handle) return handle.getSize();
    const file = await (await folder()).getFileHandle(job.key, { create: true });
    const made = await (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
    if (made.getSize() > job.size) made.truncate(0);
    handles.set(job.key, made);
    return made.getSize();
  }
  if (job.op === "write") {
    if (!handle) throw new Error("closed");
    let sent = 0;
    while (sent < job.data.length) {
      const wrote = handle.write(job.data.subarray(sent), { at: job.at + sent });
      if (!wrote) throw new DOMException("full", "QuotaExceededError");
      sent += wrote;
    }
    return job.at + sent;
  }
  if (job.op === "sweep") {
    const root = await folder();
    for await (const [name, entry] of (root as unknown as { entries(): AsyncIterable<[string, FileSystemFileHandle]> }).entries()) {
      try {
        if ((await entry.getFile()).lastModified < job.before) await root.removeEntry(name);
      } catch {
        // Another tab is still using it.
      }
    }
    return 0;
  }
  handle?.flush();
  handle?.close();
  handles.delete(job.key);
  if (job.op === "drop") await (await folder()).removeEntry(job.key).catch(() => undefined);
  return 0;
}

// One at a time and in order: a write must never overtake the one before it.
let last: Promise<void> = Promise.resolve();
onmessage = ({ data }: MessageEvent<Job & { call: number }>) => {
  last = last.then(async () => {
    try {
      postMessage({ call: data.call, value: await run(data) });
    } catch (error) {
      postMessage({ call: data.call, error: error instanceof Error ? error.name : "Error" });
    }
  });
};
