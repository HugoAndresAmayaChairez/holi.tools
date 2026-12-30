import { t } from "../i18n";
import { KINDS, type Data } from "./content";
import { readDesign, type Design } from "./design";

export interface Saved {
  id: string;
  name: string;
  folder: string;
  kind: string;
  data: Data;
  design: Design;
  created: number;
  updated: number;
}

const STORE = "codes";
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("holi-qr", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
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

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const change = db.transaction(STORE, mode);
    const request = work(change.objectStore(STORE));
    // Wait for the whole change, so "saved" is only said once it is on disk.
    change.oncomplete = () => resolve(request ? request.result : (undefined as T));
    change.onerror = () => reject(change.error);
    change.onabort = () => reject(change.error);
  });
}

export const list = async (): Promise<Saved[]> =>
  (await run<Saved[]>("readonly", (store) => store.getAll())).sort((a, b) => b.updated - a.updated);
export const get = (id: string) => run<Saved | undefined>("readonly", (store) => store.get(id));
export const put = (...codes: Saved[]) =>
  run<void>("readwrite", (store) => codes.forEach((code) => store.put(code)));
export const remove = (id: string) => run("readwrite", (store) => store.delete(id));

export const create = (code: Omit<Saved, "id" | "created" | "updated">): Saved => ({
  ...code,
  id: crypto.randomUUID(),
  created: Date.now(),
  updated: Date.now(),
});

export const toBackup = (codes: Saved[]): Blob =>
  new Blob([JSON.stringify({ app: "holi-qr", version: 1, codes })], { type: "application/json" });

/** Codes in a backup file. Throws when the file is something else. */
export function fromBackup(text: string): Saved[] {
  const raw = JSON.parse(text);
  if (raw?.app !== "holi-qr" || raw.version !== 1 || !Array.isArray(raw.codes)) throw new Error("Backup");
  return raw.codes.flatMap((item: Partial<Saved> | null) => {
    if (!item || typeof item.id !== "string" || !KINDS.some((kind) => kind.id === item.kind)) return [];
    const data = Object.fromEntries(
      Object.entries(item.data ?? {}).filter(([, text]) => typeof text === "string"),
    ) as Data;
    const time = (at: unknown) => (typeof at === "number" && Number.isFinite(at) ? at : Date.now());
    return [
      {
        id: item.id,
        name: String(item.name ?? "").slice(0, 80) || t("Sin nombre"),
        folder: String(item.folder ?? "").slice(0, 40),
        kind: item.kind as string,
        data,
        design: readDesign(item.design),
        created: time(item.created),
        updated: time(item.updated),
      },
    ];
  });
}
