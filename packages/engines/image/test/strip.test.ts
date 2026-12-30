import { describe, expect, it } from "vitest";
import { findExif, stripImageMetadata } from "../src/index.js";

const text = (value: string) => Array.from(value, (c) => c.charCodeAt(0));
const has = (bytes: Uint8Array, value: string) => Buffer.from(bytes).includes(value);

/** TIFF with rotation 6 and Artist "Secret Name". */
const tiff = [
  ...text("II"), 42, 0, 8, 0, 0, 0, 2, 0,
  0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0,
  0x3b, 1, 2, 0, 12, 0, 0, 0, 38, 0, 0, 0,
  0, 0, 0, 0, ...text("Secret Name\0"),
];
const segment = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
const scan = [...segment(0xda, [1, 2]), 0x11, 0xff, 0x00, 0x22, 0xff, 0xd0, 0x33];
const jpeg = (...extra: number[][]) => new Uint8Array([
  0xff, 0xd8, ...segment(0xe0, [...text("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]), ...extra.flat(),
  ...segment(0xdb, [9, 9]), ...scan, ...segment(0xc4, [7]), ...scan, 0xff, 0xd9,
]);

const pngChunk = (type: string, data: number[]) => [0, 0, 0, data.length, ...text(type), ...data, 0, 0, 0, 0];
const pngHead = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const riff = (type: string, data: number[]) => [...text(type), data.length, 0, 0, 0, ...data, ...(data.length % 2 ? [0] : [])];
const webp = (...chunks: number[][]) => {
  const body = [...text("WEBP"), ...chunks.flat()];
  return new Uint8Array([...text("RIFF"), body.length & 255, body.length >> 8, 0, 0, ...body]);
};

describe("stripImageMetadata", () => {
  it("removes JPEG metadata, trailing data and keeps scans and color", () => {
    const icc = segment(0xe2, [...text("ICC_PROFILE\0"), 1, 1, 5]);
    const clean = stripImageMetadata(new Uint8Array([
      ...jpeg(segment(0xe1, [...text("http://ns.adobe.com/xap/1.0/\0Secret")]), segment(0xed, text("Secret")), segment(0xe2, text("MPF\0Secret")), icc, segment(0xfe, text("Secret"))),
      ...text("Secret trailing video"),
    ]))!;
    expect(clean).toEqual(jpeg(icc));
  });

  it("keeps only the rotation from EXIF", () => {
    const source = jpeg(segment(0xe1, [...text("Exif\0\0"), ...tiff]));
    expect(has(findExif(source)!, "Secret Name")).toBe(true);
    const clean = stripImageMetadata(source)!;
    expect(has(clean, "Secret")).toBe(false);
    const exif = findExif(clean)!;
    expect(exif[8 + 1]).toBe(1);
    expect(exif[19]).toBe(6);
    expect(stripImageMetadata(clean)).toEqual(clean);
  });

  it("removes PNG text and unknown chunks and keeps the picture", () => {
    const keep = [pngChunk("IHDR", [1]), pngChunk("gAMA", [2]), pngChunk("IDAT", [3, 4])];
    const clean = stripImageMetadata(new Uint8Array([
      ...pngHead, ...keep.flat(), ...pngChunk("tEXt", text("Author\0Secret")), ...pngChunk("caBX", text("Secret")), ...pngChunk("IEND", []), ...text("Secret"),
    ]))!;
    expect(clean).toEqual(new Uint8Array([...pngHead, ...keep.flat(), ...pngChunk("IEND", [])]));
  });

  it("writes a valid checksum when a PNG is rotated", () => {
    const clean = stripImageMetadata(new Uint8Array([
      ...pngHead, ...pngChunk("IHDR", [1]), ...pngChunk("eXIf", tiff), ...pngChunk("IEND", []),
    ]))!;
    expect(has(clean, "Secret")).toBe(false);
    expect(findExif(clean)![19]).toBe(6);
  });

  it("removes WebP EXIF and XMP and fixes flags and size", () => {
    const vp8x = (flags: number) => riff("VP8X", [flags, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
    const clean = stripImageMetadata(webp(vp8x(0x1c), riff("VP8 ", [1, 2, 3]), riff("XMP ", text("Secret"))))!;
    expect(clean).toEqual(webp(vp8x(0x10), riff("VP8 ", [1, 2, 3])));
    const rotated = stripImageMetadata(webp(vp8x(0x08), riff("VP8 ", [1, 2]), riff("EXIF", tiff)))!;
    expect(has(rotated, "Secret")).toBe(false);
    expect(findExif(rotated)![19]).toBe(6);
  });

  it("removes GIF comments and keeps the animation", () => {
    const head = [...text("GIF89a"), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 9, 9, 9];
    const loop = [0x21, 0xff, 11, ...text("NETSCAPE2.0"), 3, 1, 0, 0, 0];
    const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0];
    const clean = stripImageMetadata(new Uint8Array([
      ...head, ...loop, 0x21, 0xfe, 6, ...text("Secret"), 0, 0x21, 0xff, 11, ...text("XMP DataXMP"), 6, ...text("Secret"), 0, ...frame, ...frame, 0x3b,
    ]));
    expect(clean).toEqual(new Uint8Array([...head, ...loop, ...frame, ...frame, 0x3b]));
  });

  it("rejects truncated and unsupported files", () => {
    expect(stripImageMetadata(jpeg().slice(0, 40))).toBeNull();
    expect(stripImageMetadata(new Uint8Array(text("BM123456")))).toBeNull();
  });
});
