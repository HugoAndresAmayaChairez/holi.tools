import { describe, expect, it } from "vitest";
import { parseExif } from "./exif";

/** Builds a little-endian TIFF with ASCII/byte entries in the main directory. */
function tiff(entries: [tag: number, type: number, data: Uint8Array][]) {
  const dataStart = 8 + 2 + entries.length * 12 + 4;
  const size = entries.reduce((total, [, , data]) => total + data.length, dataStart);
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  bytes.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  view.setUint16(8, entries.length, true);
  let at = dataStart;
  entries.forEach(([tag, type, data], i) => {
    const entry = 10 + i * 12;
    view.setUint16(entry, tag, true);
    view.setUint16(entry + 2, type, true);
    view.setUint32(entry + 4, data.length, true);
    view.setUint32(entry + 8, at, true);
    bytes.set(data, at);
    at += data.length;
  });
  return bytes;
}
const utf8 = (text: string) => new TextEncoder().encode(`${text}\0`);
const utf16 = (text: string) => new Uint8Array(new Uint16Array([...text, "\0"].map((c) => c.charCodeAt(0))).buffer);

describe("parseExif", () => {
  it("reads author, software, description and copyright", () => {
    expect(parseExif(tiff([
      [0x010e, 2, utf8("Beach day")],
      [0x0131, 2, utf8("Editor 1")],
      [0x013b, 2, utf8("José Pérez")],
      [0x8298, 2, utf8("(c) José")],
    ]))).toEqual({ description: "Beach day", software: "Editor 1", artist: "José Pérez", copyright: "(c) José" });
  });

  it("falls back to the author field Windows writes", () => {
    expect(parseExif(tiff([[0x9c9d, 1, utf16("María")]]))).toEqual({ artist: "María" });
  });

  it("ignores data that is not EXIF", () => {
    expect(parseExif(new Uint8Array(20))).toBeUndefined();
  });
});
