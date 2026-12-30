/**
 * Lossless image metadata removal.
 *
 * The picture data is copied byte for byte; only the blocks around it change.
 * Blocks are kept by allowlist, so unknown ones are removed too.
 */

export type ImageFormat = "jpeg" | "png" | "webp" | "gif";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** PNG chunks that change how the picture looks. */
const PNG_KEEP = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB",
  "cICP", "mDCV", "cLLI", "bKGD", "pHYs", "acTL", "fcTL", "fdAT",
]);

const WEBP_KEEP = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);

class MalformedImage extends Error {}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let text = "";
  for (let i = offset; i < offset + length && i < bytes.length; i += 1) {
    text += String.fromCharCode(bytes[i]);
  }
  return text;
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length > 8 && PNG_SIGNATURE.every((value, i) => bytes[i] === value)) return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  if (/^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return "gif";
  return null;
}

// ── EXIF ───────────────────────────────────────────────────────────

/** Reads the rotation flag (1–8) from a TIFF block; 1 when absent. */
function readOrientation(tiff: Uint8Array | null): number {
  if (!tiff || tiff.length < 14) return 1;
  const view = viewOf(tiff);
  const little = tiff[0] === 0x49;
  const ifd = view.getUint32(4, little);
  if (ifd + 2 > tiff.length) return 1;
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    const value = view.getUint16(entry + 8, little);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

/** A TIFF block holding nothing except the rotation flag. */
function orientationTiff(orientation: number): Uint8Array {
  return new Uint8Array([
    0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, // header, first directory at 8
    0, 1, // one entry
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0,
    0, 0, 0, 0, // no next directory
  ]);
}

function isTiff(bytes: Uint8Array): boolean {
  const mark = ascii(bytes, 0, 2);
  return mark === "II" || mark === "MM";
}

/** Returns the EXIF data starting at its TIFF header, or null. */
export function findExif(bytes: Uint8Array): Uint8Array | null {
  let found: Uint8Array | null = null;
  const take = (data: Uint8Array) => {
    const tiff = ascii(data, 0, 6) === "Exif\0\0" ? data.subarray(6) : data;
    if (!found && isTiff(tiff)) found = tiff;
  };
  try {
    switch (detectImageFormat(bytes)) {
      case "jpeg":
        for (const segment of jpegSegments(bytes)) {
          if (segment.marker === 0xe1 && ascii(segment.data, 0, 6) === "Exif\0\0") take(segment.data);
          if (found || segment.marker === 0xda) break;
        }
        break;
      case "png":
        for (const chunk of pngChunks(bytes)) if (chunk.type === "eXIf") take(chunk.data);
        break;
      case "webp":
        for (const chunk of webpChunks(bytes)) if (chunk.type === "EXIF") take(chunk.data);
        break;
    }
  } catch (error) {
    if (!(error instanceof MalformedImage)) throw error;
  }
  return found;
}

// ── JPEG ───────────────────────────────────────────────────────────

interface JpegSegment { marker: number; raw: Uint8Array; data: Uint8Array }

/** Walks every segment up to EOI. A scan's raw bytes include its pixel data. */
function* jpegSegments(bytes: Uint8Array): Generator<JpegSegment> {
  const empty = bytes.subarray(0, 0);
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) throw new MalformedImage("JPEG marker expected");
    while (bytes[offset + 1] === 0xff) offset += 1; // fill bytes
    const marker = bytes[offset + 1];
    if (marker === undefined) break;
    if (marker === 0xd9) {
      yield { marker, raw: bytes.subarray(offset, offset + 2), data: empty };
      return;
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    let end = offset + 2 + length;
    if (!(length >= 2) || end > bytes.length) throw new MalformedImage("JPEG segment length");
    const data = bytes.subarray(offset + 4, end);
    if (marker === 0xda) {
      // Pixel data runs until a marker that is not a stuffed 0xFF or a restart.
      while (end < bytes.length) {
        const next = bytes[end + 1];
        if (bytes[end] === 0xff && next !== undefined && next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        end += 1;
      }
    }
    yield { marker, raw: bytes.subarray(offset, end), data };
    offset = end;
  }
  throw new MalformedImage("JPEG ends early");
}

function keepJpegSegment({ marker, data }: JpegSegment): boolean {
  if (marker === 0xfe) return false; // comment
  if (marker < 0xe0 || marker > 0xef) return true;
  if (marker === 0xe0) return ascii(data, 0, 5) === "JFIF\0";
  if (marker === 0xe2) return ascii(data, 0, 12) === "ICC_PROFILE\0";
  return marker === 0xee && ascii(data, 0, 5) === "Adobe"; // color transform
}

/** JFIF may embed an uncompressed thumbnail after its 14-byte header. */
function withoutJfifThumbnail(segment: JpegSegment): Uint8Array {
  if (segment.marker !== 0xe0 || segment.data.length <= 14) return segment.raw;
  const clean = segment.raw.slice(0, 18);
  clean[2] = 0;
  clean[3] = 16;
  clean[16] = 0;
  clean[17] = 0;
  return clean;
}

function stripJpeg(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const orientation = readOrientation(findExif(bytes));
  const head: Uint8Array[] = [bytes.subarray(0, 2)];
  const rest: Uint8Array[] = [];
  for (const segment of jpegSegments(bytes)) {
    if (!keepJpegSegment(segment)) continue;
    (segment.marker === 0xe0 ? head : rest).push(withoutJfifThumbnail(segment));
  }
  if (orientation !== 1) {
    const tiff = orientationTiff(orientation);
    const length = tiff.length + 8;
    head.push(new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]), tiff);
  }
  return concat([...head, ...rest]);
}

// ── PNG ────────────────────────────────────────────────────────────

interface Chunk { type: string; raw: Uint8Array; data: Uint8Array }

function* pngChunks(bytes: Uint8Array): Generator<Chunk> {
  const view = viewOf(bytes);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const end = offset + 12 + view.getUint32(offset);
    if (end > bytes.length) throw new MalformedImage("PNG chunk length");
    const type = ascii(bytes, offset + 4, 4);
    yield { type, raw: bytes.subarray(offset, end), data: bytes.subarray(offset + 8, end - 4) };
    if (type === "IEND") return;
    offset = end;
  }
  throw new MalformedImage("PNG ends early");
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  const view = viewOf(out);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
  return out;
}

function stripPng(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const orientation = readOrientation(findExif(bytes));
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  for (const chunk of pngChunks(bytes)) {
    if (PNG_KEEP.has(chunk.type)) parts.push(chunk.raw);
    // An uppercase first letter marks a chunk that decoders must understand.
    else if (/^[A-Z]/.test(chunk.type)) throw new MalformedImage("Unknown critical PNG chunk");
    if (chunk.type === "IHDR" && orientation !== 1) parts.push(pngChunk("eXIf", orientationTiff(orientation)));
  }
  return concat(parts);
}

// ── WebP ───────────────────────────────────────────────────────────

function* webpChunks(bytes: Uint8Array): Generator<Chunk> {
  const view = viewOf(bytes);
  const fileEnd = Math.min(bytes.length, view.getUint32(4, true) + 8);
  let offset = 12;
  while (offset + 8 <= fileEnd) {
    const size = view.getUint32(offset + 4, true);
    const dataEnd = offset + 8 + size;
    if (dataEnd > bytes.length) throw new MalformedImage("WebP chunk length");
    const end = Math.min(dataEnd + (size & 1), bytes.length);
    yield { type: ascii(bytes, offset, 4), raw: bytes.subarray(offset, end), data: bytes.subarray(offset + 8, dataEnd) };
    offset = end;
  }
}

function stripWebp(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const orientation = readOrientation(findExif(bytes));
  const parts: Uint8Array[] = [bytes.slice(0, 12)];
  let extended = false;
  let hasPicture = false;
  for (const chunk of webpChunks(bytes)) {
    if (!WEBP_KEEP.has(chunk.type)) continue;
    if (chunk.type === "VP8X") {
      extended = true;
      const raw = chunk.raw.slice();
      raw[8] &= ~0x0c; // no EXIF, no XMP
      if (orientation !== 1) raw[8] |= 0x08;
      parts.push(raw);
    } else {
      if (chunk.type !== "ICCP") hasPicture = true;
      parts.push(chunk.raw);
    }
  }
  if (!hasPicture) throw new MalformedImage("WebP without picture data");
  if (extended && orientation !== 1) {
    const tiff = orientationTiff(orientation);
    const header = new Uint8Array(8);
    header.set([0x45, 0x58, 0x49, 0x46]);
    viewOf(header).setUint32(4, tiff.length, true);
    parts.push(header, tiff);
  }
  const out = concat(parts);
  viewOf(out).setUint32(4, out.length - 8, true);
  return out;
}

// ── GIF ────────────────────────────────────────────────────────────

function stripGif(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const colorTable = (flags: number) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  const skipBlocks = (start: number) => {
    let at = start;
    while (bytes[at] !== 0) {
      if (at >= bytes.length) throw new MalformedImage("GIF ends early");
      at += bytes[at] + 1;
    }
    return at + 1;
  };
  let offset = 13 + colorTable(bytes[10]);
  const parts: Uint8Array[] = [bytes.subarray(0, offset)];
  while (offset < bytes.length) {
    const kind = bytes[offset];
    if (kind === 0x3b) {
      parts.push(bytes.subarray(offset, offset + 1));
      return concat(parts);
    }
    let end: number;
    let keep = true;
    if (kind === 0x2c) {
      end = skipBlocks(offset + 11 + colorTable(bytes[offset + 9]));
    } else if (kind === 0x21) {
      const label = bytes[offset + 1];
      end = skipBlocks(offset + 2);
      if (label === 0xfe) keep = false;
      // Only the loop count matters; other application blocks hold XMP and so on.
      if (label === 0xff) keep = /^(NETSCAPE2\.0|ANIMEXTS1\.0)$/.test(ascii(bytes, offset + 3, 11));
    } else {
      throw new MalformedImage("Unknown GIF block");
    }
    if (keep) parts.push(bytes.subarray(offset, end));
    offset = end;
  }
  throw new MalformedImage("GIF ends early");
}

/**
 * Returns a copy without metadata and with identical pixels, or null when the
 * file cannot be cleaned this way and the caller has to re-encode it.
 */
export function stripImageMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  try {
    switch (detectImageFormat(bytes)) {
      case "jpeg": return stripJpeg(bytes);
      case "png": return stripPng(bytes);
      case "webp": return stripWebp(bytes);
      case "gif": return stripGif(bytes);
      default: return null;
    }
  } catch (error) {
    if (error instanceof MalformedImage) return null;
    throw error;
  }
}
