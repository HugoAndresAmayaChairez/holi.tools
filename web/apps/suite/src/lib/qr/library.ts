import { readId, readPage, readRules, type Page, type Rules } from "@holi/qr-live";
import { t } from "../i18n";
import { KINDS, kindOf, type Data } from "./content";
import { readDesign, type Design } from "./design";
import { getLink, linkOf, type LiveLink } from "./live";

/** What we last knew of an editable code. The server has the final word. */
export interface Live {
  id: string;
  state: LiveLink["state"];
  target: string;
  rules: Rules;
  total: number;
  /** Set when it opens a page of ours instead of an address. */
  page?: Page;
}

export interface Saved {
  id: string;
  name: string;
  folder: string;
  kind: string;
  data: Data;
  design: Design;
  /** Present in codes that can be edited after printing. */
  live?: Live;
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
  return raw.codes.flatMap((item: unknown) => readSaved(item) ?? []);
}

/** A code from a file or from the server, cleaned, or null when it is not one. */
function readSaved(raw: unknown): Saved | null {
  const item = raw as Partial<Saved> | null;
  if (!item || typeof item.id !== "string" || !KINDS.some((kind) => kind.id === item.kind)) return null;
  const data = Object.fromEntries(Object.entries(item.data ?? {}).filter(([, text]) => typeof text === "string")) as Data;
  const time = (at: unknown) => (typeof at === "number" && Number.isFinite(at) ? at : Date.now());
  const live = item.live;
  const liveId = readId(String(live?.id ?? ""));
  return {
    id: item.id,
    name: String(item.name ?? "").slice(0, 80) || t("Sin nombre"),
    folder: String(item.folder ?? "").slice(0, 40),
    kind: item.kind as string,
    data,
    design: readDesign(item.design),
    ...(live && liveId && {
      live: {
        id: liveId,
        state: live.state === "paused" || live.state === "blocked" ? live.state : "on",
        target: String(live.target ?? ""),
        rules: readRules(live.rules) ?? {},
        total: Number(live.total) || 0,
        ...(live.page && { page: readPage(live.page) }),
      },
    }),
    created: time(item.created),
    updated: time(item.updated),
  };
}

/** What the code itself says: its short link when it can be edited, its content when it cannot. */
export const textOf = (code: Pick<Saved, "kind" | "data" | "live">): string =>
  code.live ? linkOf(code.live.id) : kindOf(code.kind).build(code.data);

/** Only what this kind of content uses. A form also remembers what was written for the other kinds. */
export const usedData = (kind: string, data: Data): Data =>
  Object.fromEntries(kindOf(kind).fields.flatMap(({ id }) => (data[id] ? [[id, data[id]]] : [])));

/** The part of a code the server keeps so another device can draw it, and nothing else. */
export const lookOf = ({ name, folder, kind, data, design }: Omit<Saved, "id" | "created" | "updated">) => ({
  name,
  folder,
  kind,
  data: usedData(kind, data),
  design: design.logo === "file" ? design : { ...design, logoFile: "" },
});

/** The same content always gives the same text, to know whether someone changed it. */
export const contentKey = ({ kind, data }: Pick<Saved, "kind" | "data">): string => JSON.stringify([kind, usedData(kind, data)]);

/** The code as it is now: another tab or another device may have changed it. */
export async function latest(code: Saved): Promise<Saved> {
  const known = (await get(code.id)) ?? code;
  return known.live ? fromLink(await getLink(known.live.id), known) : known;
}

/** The same code after the server answered. */
export function fromLink(link: LiveLink, known?: Saved): Saved {
  const look = (link.look ?? {}) as Partial<Saved>;
  const { id, state, rules, total, created, updated } = link;
  const live = { id, state, target: link.target ?? "", rules, total, ...(link.page && { page: link.page }) };
  const fallback = { kind: "url", data: { url: link.target ?? "" } };
  const base = { ...look, id: known?.id ?? `live-${id}`, live, created, updated };
  return (readSaved(base) ?? readSaved({ ...base, ...fallback }))!;
}
