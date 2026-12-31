/** Documents kept in this browser, one shelf per kind. */
export interface Kept {
  id: string;
  label: string;
  at: number;
}
const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  db ??= (async () => {
    const asked = indexedDB.open("holi-docs", 1);
    asked.onupgradeneeded = () => {
      asked.result.createObjectStore("resumes", { keyPath: "id" });
      asked.result.createObjectStore("sales", { keyPath: "id" });
    };
    return done(asked);
  })();
  db.catch(() => (db = null));
  return db;
}
export type Shelf = "resumes" | "sales";
export async function readAll<T extends Kept>(shelf: Shelf): Promise<T[]> {
  const all = (await done((await open()).transaction(shelf).objectStore(shelf).getAll())) as T[];
  return all.sort((a, b) => b.at - a.at);
}
async function change(shelf: Shelf, use: (store: IDBObjectStore) => void): Promise<void> {
  const task = (await open()).transaction(shelf, "readwrite");
  use(task.objectStore(shelf));
  await new Promise<void>((resolve, reject) => {
    task.oncomplete = () => resolve();
    task.onabort = () => reject(task.error);
  });
}
export const keep = (shelf: Shelf, value: Kept): Promise<void> => change(shelf, (store) => store.put(value));
export const erase = (shelf: Shelf, id: string): Promise<void> => change(shelf, (store) => store.delete(id));

/** A backup is one JSON file; pictures travel inside as text. */
export async function pack(kind: Shelf, items: Kept[]): Promise<Blob> {
  const pictures = new Map<Blob, string>();
  const find = (value: unknown): Blob[] => (value instanceof Blob ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(find) : []);
  for (const blob of find(items)) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let raw = "";
    for (let at = 0; at < bytes.length; at += 8192) raw += String.fromCharCode(...bytes.subarray(at, at + 8192));
    pictures.set(blob, `data:${blob.type};base64,${btoa(raw)}`);
  }
  const text = JSON.stringify({ holi: kind, version: 1, items }, (_, value) => (value instanceof Blob ? { picture: pictures.get(value) } : value));
  return new Blob([text], { type: "application/json" });
}
/** What a backup holds, or null when the file is something else. Whoever calls checks each item. */
export function unpack(text: string): { kind: Shelf; items: unknown[] } | null {
  try {
    const read = JSON.parse(text, (_, value) => {
      const picture = value && typeof value === "object" && Object.keys(value).length === 1 && typeof value.picture === "string" && /^data:(image\/(?:jpeg|png));base64,([\w+/=]*)$/.exec(value.picture);
      return picture ? new Blob([Uint8Array.from(atob(picture[2]), (letter) => letter.charCodeAt(0))], { type: picture[1] }) : value;
    });
    return (read?.holi === "resumes" || read?.holi === "sales") && Array.isArray(read.items) ? { kind: read.holi, items: read.items } : null;
  } catch {
    return null;
  }
}
/** Take from `found` only what has the same shape as `model`, so that a damaged backup cannot break the page. */
export function shaped<T>(model: T, found: unknown): T {
  if (Array.isArray(model)) return model;
  if (model && typeof model === "object") {
    const from = (found && typeof found === "object" ? found : {}) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(model).map(([key, value]) => [key, key in from ? shaped(value, from[key]) : value])) as T;
  }
  return typeof found === typeof model && (typeof found !== "number" || Number.isFinite(found)) ? (found as T) : model;
}
