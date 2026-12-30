/** Byte helpers shared by the readers. */
export type Group = "place" | "person" | "date" | "device" | "other";
export interface Entry {
  group: Group;
  name: string;
  value: string;
  /** Coordinates, to offer a map. */
  at?: [lat: number, lon: number];
}
export interface Report {
  /** What the file is, in words; empty when we cannot read it. */
  kind: string;
  entries: Entry[];
  /** The same file without that data, when we know how to make one. */
  clean: Blob | null;
  note?: string;
}

export const text = (bytes: Uint8Array, encoding = "utf-8"): string => new TextDecoder(encoding).decode(bytes);
export const ascii = (bytes: Uint8Array, at: number, length: number): string => String.fromCharCode(...bytes.subarray(at, at + length));
export const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const starts = (bytes: Uint8Array, mark: string, at = 0): boolean => ascii(bytes, at, mark.length) === mark;
export const blobOf = (parts: (Uint8Array | Blob)[], type: string): Blob => new Blob(parts as BlobPart[], { type });

/** Add an entry when it says something and is not a repeat. */
export function note(entries: Entry[], group: Group, name: string, value: unknown, at?: Entry["at"]): void {
  // eslint-disable-next-line no-control-regex
  const clean = String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (!clean || entries.some((entry) => entry.name === name && entry.value === clean)) return;
  entries.push({ group, name, value: clean.length > 600 ? `${clean.slice(0, 600)}…` : clean, ...(at && { at }) });
}
export function notePlace(entries: Entry[], name: string, lat: number, lon: number): void {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (!lat && !lon)) return;
  note(entries, "place", name, `${lat.toFixed(5)}, ${lon.toFixed(5)}`, [lat, lon]);
}
/** "2026:05:01 10:20:30" and ISO dates, written the same way. */
export const when = (value: string): string =>
  value.replace(/^(\d{4})[:-](\d\d)[:-](\d\d)[T ]?/, "$1-$2-$3 ").replace(/^0000.*/, "").replace(/(\d\d:\d\d:\d\d)\.\d+/, "$1").trim();
