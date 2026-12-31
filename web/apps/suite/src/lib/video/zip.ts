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

const SMALL = 1e6;
export interface Packed {
  name: string;
  /** Bytes already in memory save asking the browser for them, which adds up with thousands of files. */
  blob: Blob | Uint8Array<ArrayBuffer>;
  /** When it was last changed, in milliseconds. */
  date?: number;
  /** Compress it, if that makes it smaller. */
  press?: boolean;
}
const sizeOf = (content: Packed["blob"]): number => (content instanceof Blob ? content.size : content.length);
/** Date and time as a ZIP writes them, in local time and in steps of two seconds. */
function stamp(date?: number): [time: number, day: number] {
  const at = new Date(date ?? NaN);
  const year = at.getFullYear();
  if (!(year >= 1980 && year < 2108)) return [0, 33];
  return [(at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1), ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate()];
}

/** A ZIP that points to the files instead of copying them, so heavy videos never sit in memory. */
export async function zipBlobs(files: Packed[], signal?: AbortSignal, moved?: (bytes: number) => void): Promise<Blob> {
  const parts: BlobPart[] = [];
  const index: BlobPart[] = [];
  let at = 0;
  let indexed = 0;
  let read = 0;
  // Asking for one small file at a time is mostly waiting, so the next ones are asked for in advance.
  const ahead: (Promise<Uint8Array<ArrayBuffer>> | undefined)[] = [];
  const early = (from: number) => {
    for (let next = ahead.length; next < Math.min(from + 48, files.length); next++) {
      const { blob } = files[next];
      const wait = !(blob instanceof Blob) ? Promise.resolve(blob) : blob.size < SMALL ? blob.arrayBuffer().then((data) => new Uint8Array(data)) : undefined;
      wait?.catch(() => undefined);
      ahead.push(wait);
    }
  };
  for (const [turn, { name, blob, date, press }] of files.entries()) {
    early(turn);
    let crc = 0;
    let body: Packed["blob"] = blob;
    const size = sizeOf(blob);
    const squeeze = (stream: ReadableStream) => new Response(stream.pipeThrough(new CompressionStream("deflate-raw") as ReadableWritablePair)).blob();
    let pressed: Promise<Blob> | undefined;
    const worth = press && size > 60;
    const small = ahead[turn];
    if (small) {
      signal?.throwIfAborted();
      const data = await small;
      ahead[turn] = undefined;
      crc = check(data, 0);
      if (worth) pressed = squeeze(new Blob([data]).stream());
      moved?.((read += data.length));
    } else if (blob instanceof Blob) {
      let source = blob.stream();
      if (worth) {
        const [plain, copy] = source.tee();
        source = plain;
        pressed = squeeze(copy);
        // If reading fails, the loop below is the one that says so.
        pressed.catch(() => undefined);
      }
      const reader = source.getReader();
      for (;;) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        crc = check(value, crc);
        moved?.((read += value.length));
      }
    }
    const smaller = await pressed;
    const packed = !!smaller && smaller.size < size;
    if (packed) body = smaller;
    const title = new TextEncoder().encode(name);
    // Shared by both headers: version, UTF-8 names, method, time, day, check, sizes, name.
    const facts = new DataView(new ArrayBuffer(26));
    [20, 0x800, packed ? 8 : 0, ...stamp(date)].forEach((value, i) => facts.setUint16(i * 2, value, true));
    [crc, sizeOf(body), size].forEach((value, i) => facts.setUint32(10 + i * 4, value, true));
    facts.setUint16(22, title.length, true);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), facts.buffer, title, body);
    const place = new DataView(new ArrayBuffer(14));
    place.setUint32(10, at, true);
    index.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), facts.buffer, place.buffer.slice(0), title);
    at += 30 + title.length + sizeOf(body);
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
