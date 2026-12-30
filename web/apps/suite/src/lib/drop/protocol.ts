import { LOCALE } from "../i18n";

/** What two devices say to each other. Everything here is pure and tested. */

export const newId = (): string =>
  [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{16}$/.test(value);

export type DeviceKind = "phone" | "tablet" | "computer";
export interface Device {
  id: string;
  name: string;
  kind: DeviceKind;
  /** What it is, for example "Windows · Firefox". */
  label: string;
}
export interface FileInfo {
  id: string;
  name: string;
  size: number;
  type: string;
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
  /** A message in the chat, with the files it shares. */
  | { t: "line"; id: string; text: string; files: FileInfo[]; reply?: string }
  | { t: "react"; id: string; emoji: string; on: boolean }
  | { t: "remove"; id: string }
  /** Everything a device shares, for whoever has just arrived. */
  | { t: "have"; files: FileInfo[]; more?: boolean }
  /** Asks for a shared file. Nothing is sent without asking. */
  | { t: "get"; id: string }
  | { t: "typing" }
  | { t: "name"; name: string }
  /** The leader changed the password. */
  | { t: "password"; password: string; round?: number }
  /** Our screen can be watched, or no longer. */
  | { t: "show"; id: string; on: boolean }
  /** Asks to watch a screen. `id` names the connection made for it. */
  | { t: "watch"; id: string; screen: string; on: boolean }
  /** Arranges that connection. */
  | { t: "rtc"; id: string; sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }
  /** Part of a change to the shared notes. */
  | { t: "note"; id: string; part: number; parts: number; data: string }
  | { t: "bye" };

export const MAX_TEXT = 12_000;
export const MAX_FILES = 500;
/** Files named in one message, so it fits however long their names are. */
const GROUP = 100;
export function groups(files: FileInfo[]): FileInfo[][] {
  return Array.from({ length: Math.max(1, Math.ceil(files.length / GROUP)) }, (_, at) => files.slice(at * GROUP, (at + 1) * GROUP));
}
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const words = (value: unknown, most: number): value is string => typeof value === "string" && value.length <= most;

function readFiles(value: unknown): FileInfo[] | null {
  if (!Array.isArray(value) || value.length > MAX_FILES) return null;
  const files: FileInfo[] = [];
  for (const f of value) {
    if (!f || !isId(f.id) || !words(f.name, 1000) || !isCount(f.size) || !words(f.type, 200)) return null;
    files.push({ id: f.id, name: cleanName(f.name), size: f.size, type: f.type });
  }
  return files;
}

function readSignal(id: string, m: Record<string, unknown>): Message | null {
  const sdp = m.sdp as Record<string, unknown> | undefined;
  const ice = m.ice as Record<string, unknown> | undefined;
  if (sdp) return (sdp.type === "offer" || sdp.type === "answer") && words(sdp.sdp, 50_000) ? { t: "rtc", id, sdp: { type: sdp.type, sdp: sdp.sdp } } : null;
  if (!ice || !words(ice.candidate, 1000)) return null;
  const sdpMid = words(ice.sdpMid, 50) ? ice.sdpMid : null;
  const sdpMLineIndex = isCount(ice.sdpMLineIndex) ? ice.sdpMLineIndex : null;
  return sdpMid === null && sdpMLineIndex === null ? null : { t: "rtc", id, ice: { candidate: ice.candidate, sdpMid, sdpMLineIndex } };
}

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
    if (!d || !isId(d.id) || !words(d.name, 60) || !words(d.label, 60)) return null;
    const kind = d.kind === "phone" || d.kind === "tablet" ? d.kind : "computer";
    return { t: "hello", device: { id: d.id, name: d.name, kind, label: d.label }, seen: m.seen === true };
  }
  if (m.t === "bye" || m.t === "typing") return { t: m.t };
  if (m.t === "name") return words(m.name, 60) && m.name ? { t: "name", name: m.name } : null;
  if (m.t === "password") return words(m.password, 100) && m.password ? { t: "password", password: m.password, round: isCount(m.round) ? m.round : undefined } : null;
  if (m.t === "have") {
    const files = readFiles(m.files);
    return files && { t: "have", files, more: m.more === true };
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
    case "line": {
      const files = readFiles(m.files);
      return files && words(m.text, MAX_TEXT) && (m.reply === undefined || isId(m.reply)) ? { t: "line", id, text: m.text, files, reply: m.reply } : null;
    }
    case "react":
      return words(m.emoji, 16) && /^\p{Extended_Pictographic}/u.test(m.emoji) ? { t: "react", id, emoji: m.emoji, on: m.on === true } : null;
    case "show":
      return { t: "show", id, on: m.on === true };
    case "watch":
      return isId(m.screen) ? { t: "watch", id, screen: m.screen, on: m.on === true } : null;
    case "rtc":
      return readSignal(id, m);
    case "note":
      return isCount(m.part) && isCount(m.parts) && m.parts <= 100 && m.part < m.parts && words(m.data, 40_000)
        ? { t: "note", id, part: m.part, parts: m.parts, data: m.data }
        : null;
    case "remove":
    case "get":
      return { t: m.t, id };
  }
  return null;
}

/** Keep the name people know, without paths, control or direction-changing characters. */
export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069<>:"|?*]/g, "").replace(/^\.+/, "").trim();
  return clean.slice(0, 180) || "file";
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
  return `${value.toLocaleString(LOCALE, { maximumFractionDigits: at < 2 || value >= 100 ? 0 : 1 })} ${units[at]}`;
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
