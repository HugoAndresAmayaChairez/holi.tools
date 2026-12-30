import type { FileMetadata } from "./types";

function readString(view: DataView, offset: number, length: number) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, length);
  const end = bytes.indexOf(0);
  // The standard says ASCII, but cameras and editors write UTF-8.
  return new TextDecoder().decode(end >= 0 ? bytes.subarray(0, end) : bytes);
}

function readRational(
  view: DataView,
  offset: number,
  littleEndian: boolean
): number | null {
  if (offset + 8 > view.byteLength) return null;
  const numerator = view.getUint32(offset, littleEndian);
  const denominator = view.getUint32(offset + 4, littleEndian);
  if (denominator === 0) return null;
  return numerator / denominator;
}

function gpsToDecimal(
  dms: [number, number, number],
  ref: string
): number | null {
  const [deg, min, sec] = dms;
  if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec))
    return null;
  let value = deg + min / 60 + sec / 3600;
  if (ref === "S" || ref === "W") value *= -1;
  return value;
}

/** Parses the EXIF fields Holi shows. `tiff` starts at the TIFF header. */
export function parseExif(tiff: Uint8Array): FileMetadata["exif"] {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  if (view.byteLength < 8) return undefined;

  const tiffOffset = 0;
  const endianMark = readString(view, tiffOffset, 2);
  const littleEndian = endianMark === "II";
  if (!littleEndian && endianMark !== "MM") return undefined;

  const magic = view.getUint16(tiffOffset + 2, littleEndian);
  if (magic !== 42) return undefined;

  const ifd0Rel = view.getUint32(tiffOffset + 4, littleEndian);
  const ifd0 = tiffOffset + ifd0Rel;
  if (ifd0 + 2 > view.byteLength) return undefined;

  const getValueOffset = (entryOffset: number) =>
    view.getUint32(entryOffset + 8, littleEndian);

  const readEntryValue = (entryOffset: number) => {
    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    const valueOffset = getValueOffset(entryOffset);

    const typeSize =
      type === 1 || type === 2 || type === 7
        ? 1
        : type === 3
          ? 2
          : type === 4 || type === 9
            ? 4
            : type === 5 || type === 10
              ? 8
              : 0;
    const byteCount = count * typeSize;

    const valuePtr =
      byteCount <= 4 ? entryOffset + 8 : tiffOffset + valueOffset;

    if (valuePtr < 0 || valuePtr + byteCount > view.byteLength) return null;

    return { tag, type, count, valuePtr, byteCount };
  };

  const readIfd = (ifdOffset: number) => {
    if (ifdOffset + 2 > view.byteLength) return [];
    const count = view.getUint16(ifdOffset, littleEndian);
    const entriesOffset = ifdOffset + 2;
    const entries: ReturnType<typeof readEntryValue>[] = [];
    for (let i = 0; i < count; i += 1) {
      const entryOffset = entriesOffset + i * 12;
      if (entryOffset + 12 > view.byteLength) break;
      entries.push(readEntryValue(entryOffset));
    }
    return entries;
  };

  const ifd0Entries = readIfd(ifd0);

  const exif: NonNullable<FileMetadata["exif"]> = {};

  const findEntry = (entries: ReturnType<typeof readIfd>, tag: number) =>
    entries.find((e) => e && e.tag === tag) ?? null;

  const readAscii = (entry: NonNullable<ReturnType<typeof readEntryValue>>) => {
    const raw = readString(view, entry.valuePtr, entry.byteCount);
    return raw.trim();
  };

  /** Windows stores its own copy of some fields as UTF-16 bytes. */
  const readUtf16 = (entry: NonNullable<ReturnType<typeof readEntryValue>>) => {
    const raw = tiff.subarray(entry.valuePtr, entry.valuePtr + entry.byteCount);
    return new TextDecoder("utf-16le").decode(raw).split("\0")[0].trim();
  };

  const readText = (tag: number, windowsTag?: number) => {
    const entry = findEntry(ifd0Entries, tag);
    const text = entry ? readAscii(entry) : "";
    if (text || windowsTag == null) return text;
    const windowsEntry = findEntry(ifd0Entries, windowsTag);
    return windowsEntry ? readUtf16(windowsEntry) : "";
  };

  const readShort = (entry: NonNullable<ReturnType<typeof readEntryValue>>) => {
    if (entry.type !== 3 || entry.byteCount < 2) return null;
    return view.getUint16(entry.valuePtr, littleEndian);
  };

  const makeEntry = findEntry(ifd0Entries, 0x010f);
  if (makeEntry) exif.make = readAscii(makeEntry);
  const modelEntry = findEntry(ifd0Entries, 0x0110);
  if (modelEntry) exif.model = readAscii(modelEntry);
  const artist = readText(0x013b, 0x9c9d);
  if (artist) exif.artist = artist;
  const copyright = readText(0x8298);
  if (copyright) exif.copyright = copyright;
  const software = readText(0x0131);
  if (software) exif.software = software;
  const description = readText(0x010e, 0x9c9b);
  if (description) exif.description = description;
  const orientationEntry = findEntry(ifd0Entries, 0x0112);
  if (orientationEntry) {
    const value = readShort(orientationEntry);
    if (value != null) exif.orientation = value;
  }

  const exifIfdPtrEntry = findEntry(ifd0Entries, 0x8769);
  const gpsIfdPtrEntry = findEntry(ifd0Entries, 0x8825);

  if (exifIfdPtrEntry && exifIfdPtrEntry.type === 4) {
    const rel = view.getUint32(exifIfdPtrEntry.valuePtr, littleEndian);
    const exifIfd = tiffOffset + rel;
    const exifEntries = readIfd(exifIfd);
    const dtoEntry = findEntry(exifEntries, 0x9003);
    if (dtoEntry) exif.datetimeOriginal = readAscii(dtoEntry);
  }

  if (gpsIfdPtrEntry && gpsIfdPtrEntry.type === 4) {
    const rel = view.getUint32(gpsIfdPtrEntry.valuePtr, littleEndian);
    const gpsIfd = tiffOffset + rel;
    const gpsEntries = readIfd(gpsIfd);
    const latRefEntry = findEntry(gpsEntries, 0x0001);
    const latEntry = findEntry(gpsEntries, 0x0002);
    const lonRefEntry = findEntry(gpsEntries, 0x0003);
    const lonEntry = findEntry(gpsEntries, 0x0004);

    if (latRefEntry && latEntry && lonRefEntry && lonEntry) {
      const latRef = readAscii(latRefEntry).toUpperCase();
      const lonRef = readAscii(lonRefEntry).toUpperCase();

      const readDms = (
        entry: NonNullable<ReturnType<typeof readEntryValue>>
      ): [number, number, number] | null => {
        if (entry.type !== 5 || entry.count < 3) return null;
        const values: number[] = [];
        for (let i = 0; i < 3; i += 1) {
          const r = readRational(view, entry.valuePtr + i * 8, littleEndian);
          if (r == null) return null;
          values.push(r);
        }
        return [values[0], values[1], values[2]];
      };

      const latDms = readDms(latEntry);
      const lonDms = readDms(lonEntry);
      if (latDms && lonDms) {
        const lat = gpsToDecimal(latDms, latRef);
        const lon = gpsToDecimal(lonDms, lonRef);
        if (lat != null && lon != null) exif.gps = { lat, lon };
      }
    }
  }

  return Object.keys(exif).length ? exif : undefined;
}
