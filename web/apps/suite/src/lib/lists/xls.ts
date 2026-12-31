import type { Cell, Sheet } from "./cell";
import { BUILT_IN, dress } from "./xlsx";

/** The files inside the old Office container. */
function streams(bytes: Uint8Array): Map<string, () => Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = 1 << view.getUint16(30, true);
  const small = 1 << view.getUint16(32, true);
  const at = (sector: number) => (sector + 1) * size;
  const END = 0xfffffffa;
  const list: number[] = [];
  for (let i = 0; i < 109; i++) list.push(view.getUint32(76 + i * 4, true));
  let more = view.getUint32(68, true);
  for (let guard = 0; more < END && at(more) + size <= bytes.length && guard < 10_000; guard++) {
    for (let i = 0; i < size / 4 - 1; i++) list.push(view.getUint32(at(more) + i * 4, true));
    more = view.getUint32(at(more) + size - 4, true);
  }
  const next: number[] = [];
  for (const sector of list) {
    if (sector >= END || at(sector) + size > bytes.length) continue;
    for (let i = 0; i < size / 4; i++) next.push(view.getUint32(at(sector) + i * 4, true));
  }
  const chain = (first: number, links: number[]) => {
    const found: number[] = [];
    for (let sector = first; sector < END && found.length <= links.length; sector = links[sector] ?? END) found.push(sector);
    return found;
  };
  const join = (sectors: number[], from: Uint8Array, unit: number, start: (sector: number) => number) => {
    const all = new Uint8Array(sectors.length * unit);
    sectors.forEach((sector, i) => all.set(from.subarray(start(sector), start(sector) + unit), i * unit));
    return all;
  };
  const big = (first: number) => join(chain(first, next), bytes, size, at);
  const folder = big(view.getUint32(48, true));
  const entries = new DataView(folder.buffer);
  const tinyLinks = big(view.getUint32(60, true));
  const tinyView = new DataView(tinyLinks.buffer);
  const tinyNext = Array.from({ length: tinyLinks.length / 4 }, (_, i) => tinyView.getUint32(i * 4, true));
  let tiny: Uint8Array | undefined;
  const files = new Map<string, () => Uint8Array>();
  for (let entry = 0; entry + 128 <= folder.length; entry += 128) {
    const length = entries.getUint16(entry + 64, true);
    if (!length || length > 64) continue;
    const name = new TextDecoder("utf-16le").decode(folder.subarray(entry, entry + length - 2));
    const first = entries.getUint32(entry + 116, true);
    const total = entries.getUint32(entry + 120, true);
    if (folder[entry + 66] === 5) tiny = big(first);
    else if (folder[entry + 66] === 2)
      files.set(name, () => (total < 4096 && tiny ? join(chain(first, tinyNext), tiny, small, (sector) => sector * small) : big(first)).subarray(0, total));
  }
  return files;
}

/** Reads across the records Excel cuts a long list of texts into. */
class Reader {
  private part = 0;
  at = 0;
  constructor(private parts: Uint8Array[]) {}
  private turn() {
    while (this.at >= this.parts[this.part]?.length) {
      this.part++;
      this.at = 0;
    }
  }
  byte(): number {
    this.turn();
    if (!this.parts[this.part]) throw new Error("end");
    return this.parts[this.part][this.at++];
  }
  word = () => this.byte() | (this.byte() << 8);
  long = () => (this.word() | (this.word() << 16)) >>> 0;
  skip(count: number) {
    for (let i = 0; i < count; i++) this.byte();
  }
  /** Letters may switch between one and two bytes where a record ends. */
  letters(count: number, wide: boolean): string {
    let text = "";
    for (let i = 0; i < count; i++) {
      if (this.at >= this.parts[this.part]?.length) {
        this.turn();
        wide = !!(this.byte() & 1);
      }
      text += String.fromCharCode(wide ? this.word() : this.byte());
    }
    return text;
  }
  string(count: number): string {
    const flags = this.byte();
    const runs = flags & 8 ? this.word() : 0;
    const extra = flags & 4 ? this.long() : 0;
    const text = this.letters(count, !!(flags & 1));
    this.skip(runs * 4 + extra);
    return text;
  }
}

const packed = (view: DataView, at: number): number => {
  const raw = view.getInt32(at, true);
  let value: number;
  if (raw & 2) value = raw >> 2;
  else {
    const holder = new DataView(new ArrayBuffer(8));
    holder.setInt32(4, raw & ~3, true);
    value = holder.getFloat64(0, true);
  }
  return raw & 1 ? value / 100 : value;
};

/** The .xls that Excel wrote from 1997 to 2003. */
export function readXls(bytes: Uint8Array): Sheet[] {
  const files = streams(bytes);
  if (files.has("EncryptedPackage")) throw new Error("locked");
  const data = (files.get("Workbook") ?? files.get("Book"))?.();
  if (!data) throw new Error("unknown");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const own = new Map<number, string>();
  const styles: number[] = [];
  const list: { at: number; name: string; hidden: boolean }[] = [];
  let strings: string[] = [];
  let old = false;
  const ERRORS: Record<number, string> = { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" };

  const records = (from: number, each: (type: number, at: number, length: number) => boolean | void) => {
    for (let at = from; at + 4 <= data.length; ) {
      const type = view.getUint16(at, true);
      const length = view.getUint16(at + 2, true);
      if (at + 4 + length > data.length || each(type, at + 4, length) === false) return;
      at += 4 + length;
    }
  };
  if (view.getUint16(0, true) === 0x809 && view.getUint16(4, true) !== 0x600) throw new Error("ancient");
  records(0, (type, at, length) => {
    const reader = () => new Reader([data.subarray(at, at + length)]);
    if (type === 0x2f) throw new Error("locked");
    if (type === 0x22) old = view.getUint16(at, true) === 1;
    else if (type === 0x85) {
      const from = reader();
      const start = from.long();
      const hidden = !!(from.byte() & 3);
      const sheet = from.byte() === 0;
      const name = from.string(from.byte());
      if (sheet) list.push({ at: start, name, hidden });
    } else if (type === 0x41e) {
      const from = reader();
      own.set(from.word(), from.string(from.word()));
    } else if (type === 0xe0) styles.push(view.getUint16(at + 2, true));
    else if (type === 0xfc) {
      const parts = [data.subarray(at, at + length)];
      records(at + length, (kind, start, size) => {
        if (kind !== 0x3c) return false;
        parts.push(data.subarray(start, start + size));
      });
      const from = new Reader(parts);
      from.long();
      const total = from.long();
      strings = [];
      for (let i = 0; i < total; i++) strings.push(from.string(from.word()));
    } else if (type === 0x0a) return false;
  });
  const formatAt = (style: number) => own.get(styles[style]) ?? BUILT_IN[styles[style]];
  return list.map(({ at: start, name, hidden }) => {
    const rows: Cell[][] = [];
    const put = (row: number, column: number, value: Cell) => {
      if (value === null || value === "") return;
      while (rows.length <= row) rows.push([]);
      while (rows[row].length < column) rows[row].push(null);
      rows[row][column] = value;
    };
    const number = (row: number, column: number, style: number, value: number) => put(row, column, dress(value, formatAt(style), old));
    let waiting: [number, number] | null = null;
    let depth = 0;
    records(start, (type, at, length) => {
      if (type === 0x809) depth++;
      else if (type === 0x0a) return --depth > 0;
      // A chart inside the sheet brings its own numbers.
      if (depth > 1) return;
      const row = length >= 2 ? view.getUint16(at, true) : 0;
      const column = length >= 4 ? view.getUint16(at + 2, true) : 0;
      const style = length >= 6 ? view.getUint16(at + 4, true) : 0;
      if (type === 0xfd) put(row, column, strings[view.getUint32(at + 6, true)] ?? null);
      else if (type === 0x203) number(row, column, style, view.getFloat64(at + 6, true));
      else if (type === 0x27e) number(row, column, style, packed(view, at + 6));
      else if (type === 0xbd) for (let i = 0; i < (length - 6) / 6; i++) number(row, column + i, view.getUint16(at + 4 + i * 6, true), packed(view, at + 6 + i * 6));
      else if (type === 0x205) put(row, column, data[at + 7] ? (ERRORS[data[at + 6]] ?? "#N/A") : !!data[at + 6]);
      else if (type === 0x204) {
        const from = new Reader([data.subarray(at + 6, at + length)]);
        put(row, column, from.string(from.word()));
      } else if (type === 0x06) {
        if (view.getUint16(at + 12, true) !== 0xffff) number(row, column, style, view.getFloat64(at + 6, true));
        else if (data[at + 6] === 0) waiting = [row, column];
        else if (data[at + 6] === 1) put(row, column, !!data[at + 8]);
        else if (data[at + 6] === 2) put(row, column, ERRORS[data[at + 8]] ?? "#N/A");
      } else if (type === 0x207 && waiting) {
        const from = new Reader([data.subarray(at, at + length)]);
        put(waiting[0], waiting[1], from.string(from.word()));
        waiting = null;
      }
    });
    return { name, hidden, rows };
  });
}
