/**
 * Carries files from one page to the next. They wait in this browser's own
 * storage, only for the tab that left them, and are erased when they arrive.
 */
const NAME = "holi.pass";
const HOUR = 3_600_000;
interface Parcel {
  id: string;
  at: number;
  files: File[];
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
async function shelf<T>(use: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const open = indexedDB.open(NAME, 1);
  open.onupgradeneeded = () => open.result.createObjectStore("files", { keyPath: "id" });
  const db = await done(open);
  try {
    const task = db.transaction("files", "readwrite");
    const saved = new Promise<void>((resolve, reject) => {
      task.oncomplete = () => resolve();
      task.onabort = () => reject(task.error);
    });
    saved.catch(() => undefined);
    const result = await use(task.objectStore("files"));
    await saved;
    return result;
  } finally {
    db.close();
  }
}

export async function leave(files: File[]): Promise<void> {
  const parcel: Parcel = { id: crypto.randomUUID(), at: Date.now(), files };
  await shelf((store) => done(store.put(parcel)));
  sessionStorage.setItem(NAME, parcel.id);
}
/** The files this tab left, once. */
export async function collect(): Promise<File[]> {
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(NAME);
    sessionStorage.removeItem(NAME);
  } catch {
    // Storage is blocked, so nothing could have been left.
  }
  if (!id) return [];
  return shelf(async (store) => {
    const parcel = (await done(store.get(id))) as Parcel | undefined;
    await done(store.delete(id));
    return parcel?.files ?? [];
  });
}
/** Erase what nobody came for, such as when a tab closed halfway. */
export const sweepOld = (): Promise<void> =>
  shelf(async (store) => {
    for (const { id, at } of (await done(store.getAll())) as Parcel[]) if (Date.now() - at > HOUR) await done(store.delete(id));
  });
