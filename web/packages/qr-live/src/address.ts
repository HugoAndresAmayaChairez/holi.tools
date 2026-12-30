/** No vowels, so a code never spells a word, and nothing that looks like something else. */
const LETTERS = "23456789BCDFGHJKLMNPQRSTVWXZ";
const LENGTH = 7;
const SHAPE = new RegExp(`^[${LETTERS}]{${LENGTH}}$`);

/** Stands in for the address while a code has not been saved. It is never given out. */
export const SAMPLE_ID = "X".repeat(LENGTH);

/** The id in the form we store, or empty when it cannot be one. */
export function readId(text: string): string {
  const id = text.toUpperCase();
  return SHAPE.test(id) ? id : "";
}

export function newId(): string {
  let id = "";
  while (id.length < LENGTH) {
    // Bytes past the last full turn of the alphabet would favour its first letters.
    for (const byte of crypto.getRandomValues(new Uint8Array(LENGTH * 2))) {
      if (byte < 256 - (256 % LETTERS.length) && id.length < LENGTH) id += LETTERS[byte % LETTERS.length];
    }
  }
  return id === SAMPLE_ID ? newId() : id;
}

export const MAX_ADDRESS = 2048;

/** A web address someone can be sent to, or empty. */
export function readTarget(text: unknown): string {
  if (typeof text !== "string" || !text.trim() || text.length > MAX_ADDRESS) return "";
  try {
    const url = new URL(text.trim());
    const web = url.protocol === "https:" || url.protocol === "http:";
    // A name before an @ is a common way to disguise where a link goes.
    return web && !url.username && !url.password && /[^.]\.[^.]/.test(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

/** A link typed by hand: a page, an email or a phone number. Empty when it is none of them. */
export function readLink(text: string): string {
  const typed = text.trim();
  if (/^mailto:/i.test(typed)) return readLink(typed.slice(7));
  if (/^tel:/i.test(typed)) return readLink(typed.slice(4));
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(typed)) return `mailto:${typed}`;
  if (/^\+?[\d\s().-]{7,20}$/.test(typed) && typed.replace(/\D/g, "").length >= 7 && !/^\d+(\.\d+){3}$/.test(typed)) {
    return `tel:${typed.replace(/[^\d+]/g, "")}`;
  }
  return readTarget(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
}

export interface Rules {
  /** Last day it works, as YYYY-MM-DD where the owner lives. */
  until?: string;
  /** Where iPhones and iPads go instead. */
  ios?: string;
  android?: string;
}

/** Rules ready to store, or null when one of them makes no sense. */
export function readRules(raw: unknown): Rules | null {
  if (!raw || typeof raw !== "object") return null;
  const { until, ios, android } = raw as Record<string, unknown>;
  const rules: Rules = {};
  if (until) {
    if (typeof until !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(until))) return null;
    rules.until = until;
  }
  for (const [key, value] of [["ios", ios], ["android", android]] as const) {
    if (!value) continue;
    const target = readTarget(value);
    if (!target) return null;
    rules[key] = target;
  }
  return rules;
}

const KEY = new RegExp(`^HOLI(-[${LETTERS}]{4}){7}$`);

/** The secret that proves someone's codes are theirs: about 134 bits, in groups that can be copied by hand. */
export function newKey(): string {
  const text = Array.from({ length: 4 }, newId).join("");
  return `HOLI-${text.match(/.{4}/g)?.join("-")}`;
}
/** A key as it was made, however it was typed, or empty when it cannot be one. */
export function readKey(text: string): string {
  const flat = text.toUpperCase().replace(/[^A-Z\d]/g, "").replace(/^HOLI/, "");
  const key = `HOLI-${flat.match(/.{1,4}/g)?.join("-") ?? ""}`;
  return KEY.test(key) ? key : "";
}
