import { newKey, readKey, SAMPLE_ID, type Page, type Rules } from "@holi/qr-live";
import { t } from "../i18n";
import { AGENTS, LIVE } from "../site";

/** Editable codes: the server that keeps them and the key that proves they are yours. */
const API = import.meta.env.PUBLIC_QR_API ?? "";
const LINKS = (import.meta.env.PUBLIC_QR_LINKS ?? "").replace(/\/$/, "");
const KEY = "holi.qr.key";
/** A key on its way to replace the other one, in case the answer gets lost. */
const NEXT_KEY = "holi.qr.key.next";
const KEPT = "holi.qr.key.kept";

export const linkOf = (id: string): string => `${LINKS}/${id || SAMPLE_ID}`;

export interface LiveLink {
  id: string;
  state: "on" | "paused" | "blocked";
  target: string | null;
  page: Page | null;
  rules: Rules;
  look: unknown;
  created: number;
  updated: number;
  total: number;
}
export interface Change {
  target?: string;
  page?: Page;
  rules?: Rules;
  look?: unknown;
  state?: "on" | "paused";
  zone?: string;
}
export interface Scans {
  days: { name: string; n: number }[];
  countries: { name: string; n: number }[];
  devices: { name: string; n: number }[];
}

class LiveError extends Error {}

/** What went wrong, in words for the person. */
export function explain(error: unknown): string {
  switch (error instanceof LiveError ? error.message : "") {
    case "address": return t("Escribe una dirección web completa, como https://ejemplo.com");
    case "unsafe": return t("Esa dirección está marcada como peligrosa y no la podemos usar.");
    case "loop": return t("Usa la dirección final, no otro enlace de Holi.");
    case "title": return t("Ponle un título a la página.");
    case "rules": return t("Revisa la fecha y las direcciones de las reglas.");
    case "size": return t("Es demasiado grande. Prueba con un logo o una foto más ligera.");
    case "full": return t("Llegaste al máximo de códigos editables para una clave.");
    case "busy": return t("Vas muy rápido. Espera un minuto y vuelve a intentar.");
    case "blocked": return t("Bloqueamos este código porque llevaba a un sitio peligroso.");
    case "missing": return t("Este código se eliminó o es de otra clave.");
    case "retired": return t("Esta clave ya no sirve porque la cambiaste. Abre la nueva en Mis códigos.");
    case "key": return t("Esa clave no es correcta.");
    case "storage": return t("Este navegador no deja guardar tu clave, por ejemplo en una ventana privada. Sin ella no podrías editar el código.");
    case "ended": return t("Este permiso ya terminó. Vuelve a tu asistente y conecta Holi otra vez.");
    case "offline": return t("No pudimos conectar. Revisa tu internet y vuelve a intentar.");
    default: return t("Algo falló de nuestro lado. Vuelve a intentar en un momento.");
  }
}

const says = (error: unknown, ...codes: string[]) => error instanceof LiveError && codes.includes(error.message);
/** It may work in a moment, and what is online did not change. */
export const isPassing = (error: unknown): boolean => says(error, "offline", "busy", "server");
/** The key of this browser was changed from another device. */
export const isRetired = (error: unknown): boolean => says(error, "retired");

async function call<T>(method: string, route: string, body?: unknown, key = readStored(KEY)): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`${API}/api/${route}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body !== undefined && { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new LiveError("offline");
  }
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new LiveError(answer.error ?? "server");
  return answer;
}

/* ---------- The key ---------- */

function readStored(name: string): string {
  try {
    return readKey(localStorage.getItem(name) ?? "");
  } catch {
    return "";
  }
}
/** Keep a key and make sure it is really there: losing it means losing the codes. */
function keep(name: string, key: string): void {
  try {
    localStorage.setItem(name, key);
  } catch {
    // The check below gives the answer.
  }
  if (readStored(name) !== key) throw new LiveError("storage");
}

export const myKey = (): string => (LIVE ? readStored(KEY) : "");
/** Whether the person said they have a copy of the key somewhere else. */
export const isKept = (): boolean => localStorage.getItem(KEPT) === myKey();
export const markKept = (): void => localStorage.setItem(KEPT, myKey());

function ensureKey(): void {
  if (myKey()) return;
  keep(KEY, newKey());
  // Some browsers clear what a site saved when it has not been opened for a while.
  void navigator.storage?.persist?.().catch(() => false);
}

/** Talk with the server for assistants about one that wants to use these codes. */
export async function askAgents<T>(body: { request: string; answer?: "yes" | "no"; key?: string }): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`${AGENTS}/permission`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new LiveError("offline");
  }
  const answer = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new LiveError(answer.error ?? "server");
  return answer;
}
/** Let an assistant in, with the key of this browser or a new one. Gives the address to go back to. */
export async function letIn(request: string): Promise<string> {
  ensureKey();
  return (await askAgents<{ to: string }>({ request, answer: "yes", key: myKey() })).to;
}

/** Swap the key for a new one, for when it leaked. */
export async function changeKey(): Promise<void> {
  const key = newKey();
  keep(NEXT_KEY, key);
  await call("POST", "key", { key });
  settle(key);
}
function settle(key: string): void {
  keep(KEY, key);
  localStorage.removeItem(NEXT_KEY);
}

/** Use a key made in another browser. Codes made here with another key move to it. */
export async function useKey(text: string): Promise<LiveLink[]> {
  const key = readKey(text);
  if (!key) throw new LiveError("key");
  let { links } = await call<{ links: LiveLink[] }>("GET", "links", undefined, key);
  if (!links.length) throw new LiveError("key");
  const before = myKey();
  if (before && before !== key) ({ links } = await call<{ links: LiveLink[] }>("POST", "join", { key: before }, key));
  keep(KEY, key);
  markKept();
  return links;
}
export function forgetKey(): void {
  for (const name of [KEY, NEXT_KEY, KEPT]) localStorage.removeItem(name);
}

/* ---------- The codes ---------- */

export async function listLinks(): Promise<LiveLink[]> {
  const next = readStored(NEXT_KEY);
  if (next) {
    // The last change of key was cut short: see whether the server took it.
    const { links, known } = await call<{ links: LiveLink[]; known: boolean }>("GET", "links", undefined, next);
    if (known) {
      settle(next);
      return links;
    }
    localStorage.removeItem(NEXT_KEY);
  }
  return (await call<{ links: LiveLink[] }>("GET", "links")).links;
}
export async function createLink(change: Change): Promise<LiveLink> {
  ensureKey();
  return call("POST", "links", { ...change, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}
export const getLink = (id: string) => call<LiveLink>("GET", `links/${id}`);
export const changeLink = (id: string, change: Change) => call<LiveLink>("PATCH", `links/${id}`, change);
export const deleteLink = (id: string) => call<unknown>("DELETE", `links/${id}`);
export const scansOf = (id: string) => call<Scans>("GET", `links/${id}/scans`);
