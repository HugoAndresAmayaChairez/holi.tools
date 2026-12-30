import type { Page, Rules } from "@holi/qr-live";

export type State = "on" | "paused" | "blocked" | "gone";
export interface LinkRow {
  id: string;
  owner: string | null;
  state: State;
  target: string | null;
  page: string | null;
  rules: string;
  look: string;
  zone: string;
  created: number;
  updated: number;
}

export const find = (db: D1Database, id: string) => db.prepare("SELECT * FROM links WHERE id = ?").bind(id).first<LinkRow>();
export const rulesOf = (row: LinkRow) => JSON.parse(row.rules) as Rules;
export const pageOf = (row: LinkRow) => (row.page ? (JSON.parse(row.page) as Page) : null);

/** Today where the owner lives, so their days start at their own midnight. */
export const today = (zone: string, now = new Date()): string => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
};
export function readZone(raw: unknown): string {
  try {
    return typeof raw === "string" ? new Intl.DateTimeFormat("en-US", { timeZone: raw }).resolvedOptions().timeZone : "UTC";
  } catch {
    return "UTC";
  }
}

export async function hash(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
