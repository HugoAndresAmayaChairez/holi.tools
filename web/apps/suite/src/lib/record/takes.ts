import type { Edit, Mode, Part } from "./edit";

/** One recording. Its sound and picture live apart, in chunks or in a finished file. */
export interface Take {
  id: string;
  name: string;
  created: number;
  mode: Mode;
  /** Recorded seconds, without the time on pause. */
  seconds: number;
  fps: number;
  /** False while recording. If it is still false later, the tab closed before the end. */
  done: boolean;
  parts: { part: Part; type: string; sound: boolean }[];
  /** Parts already written to a finished file. */
  ready: Part[];
  /** The shared window changed size on the way. */
  resized: boolean;
  bytes: number;
  picture?: string;
  edit?: Edit;
}

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("holi-record", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("takes", { keyPath: "id" });
      request.result.createObjectStore("chunks", { autoIncrement: true }).createIndex("part", "part");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        opening = null;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}
async function run<T>(name: "takes" | "chunks", mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const change = db.transaction(name, mode);
    const request = work(change.objectStore(name));
    change.oncomplete = () => resolve(request ? request.result : (undefined as T));
    change.onerror = () => reject(change.error);
    change.onabort = () => reject(change.error);
  });
}

export const list = async (): Promise<Take[]> => (await run<Take[]>("takes", "readonly", (store) => store.getAll())).sort((a, b) => b.created - a.created);
export const put = (take: Take) => run<void>("takes", "readwrite", (store) => void store.put(take));

const key = (id: string, part: Part) => `${id}.${part}`;
export const addChunk = (id: string, part: Part, blob: Blob) => run<void>("chunks", "readwrite", (store) => void store.add({ part: key(id, part), blob }));
export const dropChunks = (id: string, part: Part) =>
  run<void>("chunks", "readwrite", (store) => {
    const walk = store.index("part").openKeyCursor(IDBKeyRange.only(key(id, part)));
    walk.onsuccess = () => {
      if (!walk.result) return;
      store.delete(walk.result.primaryKey);
      walk.result.continue();
    };
  });

/* ---------- finished files, in the browser's private folder ---------- */
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("holi-record", { create: true });
export const partFile = key;

export async function readFile(name: string): Promise<File | null> {
  try {
    return await (await (await folder()).getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}
export async function dropFile(name: string): Promise<void> {
  try {
    await (await folder()).removeEntry(name);
  } catch {
    // It was not there, or the browser has no private folder.
  }
}
/** Exports are only a step on the way to the downloads folder. */
export async function sweep(): Promise<void> {
  try {
    const all = (await folder()) as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
    for await (const item of all.values()) {
      if (!item.name.startsWith("out-")) continue;
      const file = await (item as FileSystemFileHandle).getFile();
      if (Date.now() - file.lastModified > 3600e3) await dropFile(item.name);
    }
  } catch {
    // Nothing to sweep.
  }
}

/** The sound and picture of one part, wherever it is. */
export async function read(take: Take, part: Part): Promise<Blob | null> {
  const info = take.parts.find((one) => one.part === part);
  if (!info) return null;
  if (take.ready.includes(part)) {
    const file = await readFile(key(take.id, part));
    // A copy with its type: the private folder forgets it.
    if (file) return file.slice(0, file.size, info.type.split(";")[0]);
  }
  const chunks = await run<{ blob: Blob }[]>("chunks", "readonly", (store) => store.index("part").getAll(key(take.id, part)));
  return chunks.length ? new Blob(chunks.map(({ blob }) => blob), { type: info.type.split(";")[0] }) : null;
}
export async function remove(take: Take): Promise<void> {
  await run("takes", "readwrite", (store) => store.delete(take.id));
  for (const { part } of take.parts) {
    await dropChunks(take.id, part);
    await dropFile(key(take.id, part));
  }
}

/* A tab holds a lock while it records, so another tab does not take the recording for a lost one. */
const lock = (id: string) => `holi-record-${id}`;
export function hold(id: string): () => void {
  let release = () => {};
  void navigator.locks?.request(lock(id), () => new Promise<void>((resolve) => (release = resolve)));
  return () => release();
}
export async function held(): Promise<Set<string>> {
  const all = (await navigator.locks?.query())?.held ?? [];
  return new Set(all.map(({ name }) => name?.replace(lock(""), "") ?? ""));
}
