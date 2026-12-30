const TABLES = (() => {
  const all = Array.from({ length: 4 }, () => new Uint32Array(256));
  for (let at = 0; at < 256; at++) {
    let value = at;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    all[0][at] = value;
  }
  for (let at = 0; at < 256; at++) for (let step = 1; step < 4; step++) all[step][at] = (all[step - 1][at] >>> 8) ^ all[0][all[step - 1][at] & 255];
  return all;
})();
function check(data: Uint8Array, from: number): number {
  const [a, b, c, d] = TABLES;
  let crc = ~from;
  let at = 0;
  for (const end = data.length - 3; at < end; at += 4) {
    crc ^= data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24);
    crc = d[crc & 255] ^ c[(crc >>> 8) & 255] ^ b[(crc >>> 16) & 255] ^ a[crc >>> 24];
  }
  for (; at < data.length; at++) crc = a[(crc ^ data[at]) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/** The most a plain ZIP can hold, with room for its own notes. */
export const ZIP_LIMIT = 4e9;

/** A ZIP that points to the files instead of copying them, so heavy videos never sit in memory. */
export async function zipBlobs(files: { name: string; blob: Blob }[], signal?: AbortSignal): Promise<Blob> {
  const parts: BlobPart[] = [];
  const index: BlobPart[] = [];
  let at = 0;
  let indexed = 0;
  for (const { name, blob } of files) {
    let crc = 0;
    const reader = blob.stream().getReader();
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      crc = check(value, crc);
    }
    const title = new TextEncoder().encode(name);
    // Shared by both headers: version, UTF-8 names, stored as is, 1 January 1980, check, sizes, name.
    const facts = new DataView(new ArrayBuffer(26));
    [20, 0x800, 0, 0, 33].forEach((value, i) => facts.setUint16(i * 2, value, true));
    [crc, blob.size, blob.size].forEach((value, i) => facts.setUint32(10 + i * 4, value, true));
    facts.setUint16(22, title.length, true);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), facts.buffer, title, blob);
    const place = new DataView(new ArrayBuffer(14));
    place.setUint32(10, at, true);
    index.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), facts.buffer, place.buffer.slice(0), title);
    at += 30 + title.length + blob.size;
    indexed += 46 + title.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, indexed, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...index, end.buffer], { type: "application/zip" });
}
