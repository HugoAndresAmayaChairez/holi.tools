import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { inspect } from "./inspect";

const word = (value: number) => [value >> 8, value & 255];
const long = (value: number) => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
const chars = (value: string) => [...value].map((char) => char.charCodeAt(0));
const segment = (mark: number, body: number[]) => [0xff, mark, ...word(body.length + 2), ...body];
const box = (type: string, body: number[]) => [...long(body.length + 8), ...chars(type), ...body];
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const see = (bytes: number[] | Uint8Array) => inspect(new Blob([new Uint8Array(bytes)]));

/** EXIF with an orientation, a camera, and 19°30' N 99° W. */
const exif = (() => {
  const field = (tag: number, type: number, count: number, value: number[]) => [...word(tag), ...word(type), ...long(count), ...value];
  const gpsAt = 8 + 2 + 3 * 12 + 4;
  const dataAt = gpsAt + 2 + 4 * 12 + 4;
  const angle = (degrees: number, minutes: number) => [degrees, minutes, 0].flatMap((value) => [...long(value), ...long(1)]);
  return [
    ...chars("MM"), 0, 42, ...long(8),
    ...word(3), ...field(0x010f, 2, 4, chars("Cam\0")), ...field(0x0112, 3, 1, [0, 6, 0, 0]), ...field(0x8825, 4, 1, long(gpsAt)), ...long(0),
    ...word(4), ...field(1, 2, 2, chars("N\0\0\0")), ...field(2, 5, 3, long(dataAt)), ...field(3, 2, 2, chars("W\0\0\0")), ...field(4, 5, 3, long(dataAt + 24)), ...long(0),
    ...angle(19, 30), ...angle(99, 0),
  ];
})();

describe("photos", () => {
  const drawing = [...segment(0xdb, [0, 1, 2]), ...segment(0xda, [9]), 1, 0xff, 0, 2, 0xff, 0xd0, 3];
  it("reads a JPEG and keeps its drawing, turned as it was", async () => {
    const photo = [0xff, 0xd8, ...segment(0xe1, [...chars("Exif\0\0"), ...exif]), ...segment(0xfe, chars("hola")), ...drawing, 0xff, 0xd9, ...chars("secreto")];
    const report = await see(photo);
    expect(report.entries).toContainEqual({ group: "place", name: "Coordenadas", value: "19.50000, -99.00000", at: [19.5, -99] });
    expect(report.entries.map((entry) => entry.value)).toEqual(expect.arrayContaining(["Cam", "hola"]));
    expect(report.left).toEqual([]);
    const clean = [...(await bytesOf(report.clean!))];
    expect(clean.slice(-drawing.length - 2)).toEqual([...drawing, 0xff, 0xd9]);
    expect(String.fromCharCode(...clean)).not.toMatch(/Cam|hola|secreto/);
    expect(clean[4 + 2 + 6 + 19]).toBe(6);
  });
  it("cleans PNG text", async () => {
    const chunk = (type: string, body: number[]) => [...long(body.length), ...chars(type), ...body, 0, 0, 0, 0];
    const report = await see([0x89, ...chars("PNG\r\n"), 0x1a, 10, ...chunk("IHDR", [1]), ...chunk("tEXt", chars("Author\0Ana")), ...chunk("IEND", [])]);
    expect(report.entries).toEqual([{ group: "person", name: "Autor", value: "Ana" }]);
    expect(report.clean!.size).toBe(8 + 13 + 12);
  });
  it("cleans WebP and fixes its flags and size", async () => {
    const chunk = (type: string, body: number[]) => [...chars(type), body.length, 0, 0, 0, ...body, ...(body.length % 2 ? [0] : [])];
    const inside = [...chars("WEBP"), ...chunk("VP8X", [0b1100, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...chunk("VP8 ", [1, 2]), ...chunk("EXIF", exif)];
    const report = await see([...chars("RIFF"), inside.length, 0, 0, 0, ...inside]);
    const clean = await bytesOf(report.clean!);
    expect(report.entries.length).toBeGreaterThan(1);
    expect(report.left).toEqual([]);
    expect(clean[4]).toBe(clean.length - 8);
    expect(clean[20]).toBe(0b1000);
  });
});

describe("videos", () => {
  it("blanks the place without moving anything", async () => {
    const place = chars("+19.5000-099.0000/");
    const file = [
      ...box("ftyp", chars("isom\0\0\0\0")),
      ...box("moov", [...box("mvhd", [0, 0, 0, 0, ...long(3_800_000_000), ...long(0), 7]), ...box("udta", box("\xa9xyz", [...word(place.length), 0, 0, ...place]))]),
      ...box("mdat", [1, 2, 3]),
    ];
    const report = await see(file);
    expect(report.entries.map((entry) => entry.name)).toEqual(["Creado", "Coordenadas"]);
    expect(report.left).toEqual([]);
    const clean = await bytesOf(report.clean!);
    expect(clean.length).toBe(file.length);
    expect([...clean.slice(-3)]).toEqual([1, 2, 3]);
  });
});

describe("documents", () => {
  it("removes names from Word but not from its text", async () => {
    const report = await see(zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "docProps/core.xml": strToU8("<cp:coreProperties><dc:creator>Ana &amp; Luis</dc:creator></cp:coreProperties>"),
      "word/document.xml": strToU8('<w:ins w:author="Rosa"><w:t>Rosa firmó</w:t></w:ins><w:style name="Normal"/>'),
    }));
    expect(report.entries.map((entry) => entry.value)).toEqual(["Ana & Luis", "Rosa"]);
    expect(report.left).toEqual([]);
    expect(strFromU8(unzipSync(await bytesOf(report.clean!))["word/document.xml"])).toBe('<w:ins w:author="Autor"><w:t>Rosa firmó</w:t></w:ins><w:style name="Normal"/>');
  });
  it("cleans a PDF", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.setAuthor("Ana Pérez");
    const report = await see(await pdf.save());
    expect(report.entries).toContainEqual({ group: "person", name: "Autor", value: "Ana Pérez" });
    expect(report.left).toEqual([]);
    expect((await PDFDocument.load(await bytesOf(report.clean!))).getPageCount()).toBe(1);
  });
});

it("says so when it cannot read a file", async () => {
  expect(await see(chars("hola"))).toMatchObject({ kind: "", clean: null });
  expect((await see([0xff, 0xd8, 1, 2, 3, 4, 5, 6])).clean).toBeNull();
});
