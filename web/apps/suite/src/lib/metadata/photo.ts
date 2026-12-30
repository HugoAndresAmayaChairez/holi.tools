import { t } from "../i18n";
import { unzlibSync } from "fflate";
import { ascii, blobOf, note, starts, text, viewOf, type Entry, type Report } from "./bytes";
import { readExif, readIptc, readXmp, uprightExif } from "./tags";

/** Keep only the parts that draw the picture. `upright` keeps a turned photo turned. */
export function readJpeg(bytes: Uint8Array, upright = true): { entries: Entry[]; parts: Uint8Array[] } {
  const entries: Entry[] = [];
  const parts: Uint8Array[] = [];
  const view = viewOf(bytes);
  let orientation = 1;
  let at = 2;
  let end = 0;
  while (at + 4 <= bytes.length && !end) {
    if (bytes[at] !== 0xff) throw new Error("Broken JPEG");
    const mark = bytes[at + 1];
    if (mark === 0xff) {
      at++;
      continue;
    }
    if (mark === 0xd9) {
      end = at + 2;
      break;
    }
    const size = view.getUint16(at + 2) + 2;
    const body = bytes.subarray(at + 4, at + size);
    let keep = true;
    if (mark === 0xe1 && starts(body, "Exif\0")) {
      keep = false;
      const turn = readExif(body.slice(6), entries);
      if (turn > 1) orientation = turn;
    } else if (mark === 0xe1) {
      keep = false;
      readXmp(text(body), entries);
    } else if (mark === 0xed) {
      keep = false;
      if (starts(body, "Photoshop 3.0\0")) readIptc(body.slice(14), entries);
    } else if (mark === 0xfe) {
      keep = false;
      note(entries, "other", t("Comentario"), text(body));
    } else if (mark === 0xeb) {
      keep = false;
      if (/c2pa/.test(text(body, "latin1"))) note(entries, "other", t("Credenciales de contenido"), t("Un registro firmado de cómo se hizo la imagen"));
    } else if (mark >= 0xe0 && mark <= 0xef) {
      // Colour profiles and the Adobe marker change how the photo looks.
      keep = mark === 0xe0 || (mark === 0xe2 && starts(body, "ICC_PROFILE")) || (mark === 0xee && starts(body, "Adobe"));
      if (mark === 0xe2 && starts(body, "MPF")) note(entries, "other", t("Imágenes extra"), t("Otra versión de la foto escondida al final"));
    }
    if (keep) parts.push(bytes.subarray(at, at + size));
    at += size;
    if (mark !== 0xda) continue;
    // The drawing itself: it ends at the next marker that is not a restart or an escaped byte.
    const from = at;
    while (at + 1 < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0 && !(bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7))) at++;
    if (at + 1 >= bytes.length) at = bytes.length;
    parts.push(bytes.subarray(from, at));
  }
  const head: Uint8Array[] = [new Uint8Array([0xff, 0xd8])];
  if (parts[0]?.[1] === 0xe0) head.push(parts.shift()!);
  if (upright && orientation > 1) {
    const exif = uprightExif(orientation);
    head.push(new Uint8Array([0xff, 0xe1, 0, exif.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0]), exif);
  }
  return { entries, parts: [...head, ...parts, new Uint8Array([0xff, 0xd9])] };
}

const TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
function pngChunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12);
  const view = viewOf(out);
  view.setUint32(0, body.length);
  out.set([...type].map((char) => char.charCodeAt(0)), 4);
  out.set(body, 8);
  let sum = 0xffffffff;
  for (const byte of out.subarray(4, body.length + 8)) sum = TABLE[(sum ^ byte) & 255] ^ (sum >>> 8);
  view.setUint32(body.length + 8, ~sum >>> 0);
  return out;
}
const PNG_NAMES: Record<string, [Entry["group"], string]> = {
  author: ["person", t("Autor")], artist: ["person", t("Autor")], copyright: ["person", t("Derechos")], software: ["device", t("Programa")], source: ["device", t("Origen")],
  "creation time": ["date", t("Creada")], title: ["other", t("Título")], description: ["other", t("Descripción")], comment: ["other", t("Comentario")],
  parameters: ["other", t("Instrucciones de IA")], prompt: ["other", t("Instrucciones de IA")], workflow: ["other", t("Flujo de IA")],
};
export function readPng(bytes: Uint8Array): { entries: Entry[]; parts: Uint8Array[] } {
  const entries: Entry[] = [];
  const parts = [bytes.subarray(0, 8)];
  const view = viewOf(bytes);
  for (let at = 8; at + 12 <= bytes.length; ) {
    const size = view.getUint32(at);
    const type = ascii(bytes, at + 4, 4);
    const body = bytes.subarray(at + 8, at + 8 + size);
    const next = at + 12 + size;
    if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
      const split = body.indexOf(0);
      const name = text(body.subarray(0, split), "latin1");
      let value = "";
      try {
        if (type === "tEXt") value = text(body.subarray(split + 1), "latin1");
        else if (type === "zTXt") value = text(unzlibSync(body.subarray(split + 2)), "latin1");
        else {
          const language = body.indexOf(0, split + 3);
          const start = body.indexOf(0, language + 1) + 1;
          value = text(body[split + 1] ? unzlibSync(body.subarray(start)) : body.subarray(start));
        }
      } catch {
        value = t("No se pudo descifrar");
      }
      if (name === "XML:com.adobe.xmp") readXmp(value, entries);
      else {
        const [group, label] = PNG_NAMES[name.toLowerCase()] ?? ["other", name];
        note(entries, group, label, value);
      }
    } else if (type === "eXIf") {
      const turn = readExif(body.slice(), entries);
      if (turn > 1) parts.push(pngChunk("eXIf", uprightExif(turn)));
    } else if (type === "tIME" && size === 7) {
      const two = (value: number) => String(value).padStart(2, "0");
      note(entries, "date", t("Modificada"), `${view.getUint16(at + 8)}-${two(body[2])}-${two(body[3])} ${two(body[4])}:${two(body[5])}`);
    } else if (type === "caBX") note(entries, "other", t("Credenciales de contenido"), t("Un registro firmado de cómo se hizo la imagen"));
    else parts.push(bytes.subarray(at, next));
    at = next;
    if (type === "IEND") break;
  }
  return { entries, parts };
}

export function readWebp(bytes: Uint8Array): { entries: Entry[]; parts: Uint8Array[] } {
  const entries: Entry[] = [];
  const parts: Uint8Array[] = [bytes.slice(0, 12)];
  const view = viewOf(bytes);
  let flags: Uint8Array | null = null;
  let turned = false;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const type = ascii(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    const body = bytes.subarray(at + 8, at + 8 + size);
    const next = at + 8 + size + (size % 2);
    if (type === "EXIF") {
      const turn = readExif(body.slice(starts(body, "Exif\0") ? 6 : 0), entries);
      if (turn > 1) {
        const exif = uprightExif(turn);
        const part = new Uint8Array(exif.length + 8);
        part.set([0x45, 0x58, 0x49, 0x46, exif.length]);
        part.set(exif, 8);
        parts.push(part);
        turned = true;
      }
    }
    else if (type === "XMP ") readXmp(text(body), entries);
    else if (type === "C2PA") note(entries, "other", t("Credenciales de contenido"), t("Un registro firmado de cómo se hizo la imagen"));
    else {
      const part = bytes.slice(at, next);
      if (type === "VP8X") flags = part;
      parts.push(part);
    }
    at = next;
  }
  if (flags) flags[8] &= turned ? ~0b0100 : ~0b1100;
  viewOf(parts[0]).setUint32(4, parts.reduce((sum, part) => sum + part.length, -8), true);
  return { entries, parts };
}

export const photoReport = (kind: string, type: string, { entries, parts }: { entries: Entry[]; parts: Uint8Array[] }): Report => ({
  kind,
  entries,
  clean: blobOf(parts, type),
});
