/** What two devices say to each other. Everything here is pure and tested. */

/** No 0/O, 1/I/L or U: codes are read aloud and typed on phones. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 8;

export function newCode(): string {
  let code = "";
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // Skip the tail that would favour the first letters.
    if (byte < 256 - (256 % LETTERS.length)) code += LETTERS[byte % LETTERS.length];
  }
  return code;
}
/** A code from what someone typed, pasted or scanned, or "" when it is not one. */
export function readCode(text: string): string {
  const part = text.includes("#") ? text.slice(text.lastIndexOf("#") + 1) : text;
  const code = part.toUpperCase().replace(/[\s-]/g, "");
  return code.length === CODE_LENGTH && [...code].every((letter) => LETTERS.includes(letter)) ? code : "";
}
export const showCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

export const newId = (): string =>
  [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{16}$/.test(value);

export type DeviceKind = "phone" | "tablet" | "computer";
export interface Device {
  id: string;
  name: string;
  kind: DeviceKind;
}
export type Message =
  /** Repeated until the other side answers with `seen`. */
  | { t: "hello"; device: Device; seen: boolean }
  /** `no` names the file in the binary frames that follow. */
  | { t: "offer"; id: string; no: number; name: string; size: number; type: string }
  /** Send from here on: 0 the first time, more when a cut transfer resumes. */
  | { t: "want"; id: string; offset: number }
  /** Bytes the receiver has stored. */
  | { t: "ack"; id: string; offset: number }
  | { t: "cancel"; id: string; why?: "full" | "read" }
  | { t: "text"; id: string; text: string };

export const MAX_TEXT = 12_000;
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const words = (value: unknown, most: number): value is string => typeof value === "string" && value.length <= most;

/** The other side is a stranger's browser until proven otherwise: check every field. */
export function readMessage(raw: string): Message | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object") return null;
  if (m.t === "hello") {
    const d = m.device as Record<string, unknown> | null;
    if (!d || !isId(d.id) || !words(d.name, 60)) return null;
    const kind = d.kind === "phone" || d.kind === "tablet" ? d.kind : "computer";
    return { t: "hello", device: { id: d.id, name: d.name, kind }, seen: m.seen === true };
  }
  if (!isId(m.id)) return null;
  const id = m.id;
  switch (m.t) {
    case "offer":
      return isCount(m.no) && m.no < 2 ** 32 && isCount(m.size) && words(m.name, 1000) && words(m.type, 200)
        ? { t: "offer", id, no: m.no, name: cleanName(m.name), size: m.size, type: m.type }
        : null;
    case "want":
    case "ack":
      return isCount(m.offset) ? { t: m.t, id, offset: m.offset } : null;
    case "cancel":
      return { t: "cancel", id, why: m.why === "full" || m.why === "read" ? m.why : undefined };
    case "text":
      return words(m.text, MAX_TEXT) ? { t: "text", id, text: m.text } : null;
  }
  return null;
}

/** Keep the name people know, without paths, control or direction-changing characters. */
export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"|?*]/g, "").replace(/^\.+/, "").trim();
  return clean.slice(0, 180) || "archivo";
}

/** Frame: file number (4 bytes), offset (8 bytes), then the data. */
export const HEAD = 12;
/** The largest message every browser accepts. */
export const FRAME = 64 * 1024;
export function makeFrame(no: number, offset: number, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(HEAD + data.length);
  const view = new DataView(frame.buffer);
  view.setUint32(0, no);
  view.setFloat64(4, offset);
  frame.set(data, HEAD);
  return frame;
}
export function readFrame(raw: ArrayBuffer): { no: number; offset: number; data: Uint8Array<ArrayBuffer> } | null {
  if (raw.byteLength <= HEAD) return null;
  const view = new DataView(raw);
  return { no: view.getUint32(0), offset: view.getFloat64(4), data: new Uint8Array(raw, HEAD) };
}

export function showSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let at = 0;
  let value = bytes;
  while (value >= 1000 && at < units.length - 1) {
    value /= 1000;
    at++;
  }
  return `${value.toLocaleString("es-MX", { maximumFractionDigits: at < 2 || value >= 100 ? 0 : 1 })} ${units[at]}`;
}
export function showTime(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min`;
}
/** The address inside a text that is nothing but a web address. */
export function onlyLink(text: string): string {
  const trimmed = text.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return "";
  try {
    return new URL(trimmed).href;
  } catch {
    return "";
  }
}
