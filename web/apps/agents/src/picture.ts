import { encode } from "uqr";
import { toBase64 } from "./seal";

/** Empty modules around the code; readers need four. */
const EDGE = 4;

/** Rows of dark modules, or null when the text does not fit in a code. */
export function modules(text: string): boolean[][] | null {
  try {
    return encode(text, { ecc: "M", border: EDGE }).data;
  } catch {
    return null;
  }
}

export function toSvg(rows: boolean[][]): string {
  const size = rows.length;
  // One bar per run of dark modules keeps the text short.
  const bars = rows.map((row, y) => [...row.map((dark) => (dark ? "1" : "0")).join("").matchAll(/1+/g)].map(({ 0: run, index }) => `M${index} ${y}h${run.length}v1h-${run.length}z`).join("")).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${bars}"/></svg>`;
}

const CRC = Uint32Array.from({ length: 256 }, (_, byte) => {
  for (let bit = 0; bit < 8; bit++) byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0);
  return byte;
});
const crcOf = (bytes: Uint8Array): number => {
  let crc = -1;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC[(crc ^ byte) & 255];
  return ~crc >>> 0;
};
function chunk(name: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(name), 4);
  out.set(data, 8);
  view.setUint32(data.length + 8, crcOf(out.subarray(4, data.length + 8)));
  return out;
}

/** A PNG with one bit per pixel, as base64. */
export async function toPng(rows: boolean[][]): Promise<string> {
  const scale = Math.max(4, Math.ceil(512 / rows.length));
  const side = rows.length * scale;
  const width = Math.ceil(side / 8);
  const raw = new Uint8Array((width + 1) * side);
  // Every row of modules is drawn once and copied: the free plan gives a request little processor time.
  rows.forEach((row, at) => {
    const line = new Uint8Array(width + 1);
    for (let x = 0; x < side; x++) if (!row[Math.floor(x / scale)]) line[1 + (x >> 3)] |= 128 >> (x & 7);
    for (let copy = 0; copy < scale; copy++) raw.set(line, (at * scale + copy) * (width + 1));
  });
  const packed = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).bytes();
  const head = new Uint8Array(13);
  new DataView(head.buffer).setUint32(0, side);
  new DataView(head.buffer).setUint32(4, side);
  head[8] = 1;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", head), chunk("IDAT", packed), chunk("IEND", new Uint8Array())];
  return toBase64(new Uint8Array(parts.flatMap((part) => [...part])));
}
