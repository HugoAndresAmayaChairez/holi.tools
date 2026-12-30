/** A file inside the export. Nothing is read until it is needed. */
export interface Entry {
  name: string;
  size: number;
  /** Two entries with the same mark have the same content. */
  mark: string;
  /** The first bytes, without unpacking the rest. */
  head(length: number): Promise<Uint8Array>;
  bytes(): Promise<Uint8Array>;
}

/** The export names its files without folders; a Mac may add some when it packs them again. */
const base = (path: string): string => path.slice(path.lastIndexOf("/") + 1).normalize("NFC");

export function loose(file: File): Entry {
  const read = async (end: number) => new Uint8Array(await file.slice(0, end).arrayBuffer());
  return {
    name: base(file.name),
    size: file.size,
    mark: `${file.name} ${file.size}`,
    head: read,
    bytes: () => read(file.size),
  };
}

const at = async (file: Blob, start: number, end: number) => new DataView(await file.slice(start, end).arrayBuffer());

/** Read a ZIP's directory. Entries stay in the file on disk, so exports larger than the memory still open. */
export async function openZip(file: Blob): Promise<Entry[]> {
  const from = Math.max(0, file.size - 66_000);
  const tail = await at(file, from, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Not a ZIP");
  let total = tail.getUint16(end + 10, true);
  let length = tail.getUint32(end + 12, true);
  let start = tail.getUint32(end + 16, true);
  if (total === 0xffff || length === 0xffffffff || start === 0xffffffff) {
    if (end < 20 || tail.getUint32(end - 20, true) !== 0x07064b50) throw new Error("Broken ZIP64");
    const place = Number(tail.getBigUint64(end - 12, true));
    const wide = await at(file, place, place + 56);
    total = Number(wide.getBigUint64(32, true));
    length = Number(wide.getBigUint64(40, true));
    start = Number(wide.getBigUint64(48, true));
  }
  const list = await at(file, start, start + length);
  const text = new TextDecoder();
  const found: Entry[] = [];
  for (let n = 0, p = 0; n < total && p + 46 <= list.byteLength; n++) {
    if (list.getUint32(p, true) !== 0x02014b50) throw new Error("Broken ZIP");
    const locked = list.getUint16(p + 8, true) & 1;
    const method = list.getUint16(p + 10, true);
    const crc = list.getUint32(p + 16, true);
    let packed = list.getUint32(p + 20, true);
    let size = list.getUint32(p + 24, true);
    const nameEnd = p + 46 + list.getUint16(p + 28, true);
    const extraEnd = nameEnd + list.getUint16(p + 30, true);
    let offset = list.getUint32(p + 42, true);
    const path = text.decode(new Uint8Array(list.buffer, p + 46, nameEnd - p - 46));
    for (let q = nameEnd; q + 4 <= extraEnd; q += 4 + list.getUint16(q + 2, true)) {
      if (list.getUint16(q, true) !== 1) continue;
      let r = q + 4;
      const next = () => Number(list.getBigUint64((r += 8) - 8, true));
      if (size === 0xffffffff) size = next();
      if (packed === 0xffffffff) packed = next();
      if (offset === 0xffffffff) offset = next();
    }
    p = extraEnd + list.getUint16(p + 32, true);
    if (path.endsWith("/") || path.startsWith("__MACOSX/") || locked || (method !== 0 && method !== 8)) continue;
    const body = async (): Promise<Blob> => {
      const local = await at(file, offset, offset + 30);
      const begin = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      return file.slice(begin, begin + packed);
    };
    const read = async (limit: number): Promise<Uint8Array> => {
      const blob = await body();
      if (method === 0) return new Uint8Array(await blob.slice(0, limit).arrayBuffer());
      const reader = blob.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const out = new Uint8Array(Math.min(limit, size));
      let filled = 0;
      while (filled < out.length) {
        const { done, value } = await reader.read();
        if (done) break;
        const part = value.subarray(0, out.length - filled);
        out.set(part, filled);
        filled += part.length;
      }
      await reader.cancel().catch(() => {});
      return out.subarray(0, filled);
    };
    found.push({ name: base(path), size, mark: `${crc} ${size}`, head: read, bytes: () => read(size) });
  }
  return found;
}
