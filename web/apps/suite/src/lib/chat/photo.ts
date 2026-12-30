import type { Shape } from "./layout";

export interface Photo extends Shape {
  /** Colour channels of a JPEG that a PDF can hold as it is; 0 when it has to be drawn again. */
  jpeg: number;
}

/** Size of a picture from its first bytes. */
export function readPhoto(bytes: Uint8Array): Photo | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  try {
    if (view.getUint16(0) === 0xffd8) return readJpeg(view);
    if (view.getUint32(0) === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20), jpeg: 0 };
    if (word(0) === "GIF8") return { width: view.getUint16(6, true), height: view.getUint16(8, true), jpeg: 0 };
    if (word(0) === "RIFF" && word(8) === "WEBP") {
      const kind = word(12);
      if (kind === "VP8X") return { width: 1 + (view.getUint32(24, true) & 0xffffff), height: 1 + (view.getUint32(26, true) >>> 8), jpeg: 0 };
      if (kind === "VP8 ") return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff, jpeg: 0 };
      const bits = view.getUint32(21, true);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff), jpeg: 0 };
    }
  } catch {
    // Shorter than it says: whoever asked tries with more bytes.
  }
  return null;
}

function readJpeg(view: DataView): Photo | null {
  let turn = 1;
  for (let at = 2; at + 9 < view.byteLength; ) {
    if (view.getUint8(at) !== 0xff) return null;
    const mark = view.getUint8(at + 1);
    if (mark === 0xff) {
      at++;
      continue;
    }
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      const [height, width, parts] = [view.getUint16(at + 5), view.getUint16(at + 7), view.getUint8(at + 9)];
      const ready = turn === 1 && mark <= 0xc2 && (parts === 1 || parts === 3) ? parts : 0;
      return turn > 4 ? { width: height, height: width, jpeg: 0 } : { width, height, jpeg: ready };
    }
    const length = view.getUint16(at + 2);
    if (mark === 0xe1 && view.getUint32(at + 4) === 0x45786966) {
      const base = at + 10;
      const little = view.getUint16(base) === 0x4949;
      const list = base + view.getUint32(base + 4, little);
      for (let n = 0; n < view.getUint16(list, little); n++)
        if (view.getUint16(list + 2 + n * 12, little) === 0x112) turn = view.getUint16(list + 10 + n * 12, little);
    }
    at += 2 + length;
  }
  return null;
}

/** Seconds a voice note lasts: the last page of an Ogg file counts its samples, 48,000 each second. */
export function voiceLength(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 60 || view.getUint32(0) !== 0x4f676753) return 0;
  for (let at = bytes.length - 27; at > 0; at--)
    if (view.getUint32(at) === 0x4f676753) return Number(view.getBigInt64(at + 6, true)) / 48_000;
  return 0;
}
