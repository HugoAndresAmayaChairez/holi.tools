import { t } from "../i18n";
import { ascii, blobOf, note, notePlace, starts, text, viewOf, when, type Entry, type Report } from "./bytes";
import { readExif, readXmp, uprightExif } from "./tags";

interface Box {
  type: string;
  start: number;
  body: number;
  end: number;
}
function boxes(bytes: Uint8Array, from = 0, to = bytes.length): Box[] {
  const view = viewOf(bytes);
  const found: Box[] = [];
  for (let at = from; at + 8 <= to; ) {
    let size = view.getUint32(at);
    let head = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) break;
    found.push({ type: ascii(bytes, at + 4, 4), start: at, body: at + head, end: at + size });
    at += size;
  }
  return found;
}
/** QuickTime writes "meta" without the version that MP4 puts before its boxes. */
const metaBody = (bytes: Uint8Array, box: Box) => (ascii(bytes, box.body + 4, 4) === "hdlr" ? box.body : box.body + 4);

const NAMES: Record<string, [Entry["group"], string]> = {
  "©mak": ["device", t("Marca")], "©mod": ["device", t("Modelo")], "©swr": ["device", t("Programa")], "©too": ["device", t("Programa")], "©nam": ["other", t("Título")],
  "©cmt": ["other", t("Comentario")], "©des": ["other", t("Descripción")], desc: ["other", t("Descripción")], "©day": ["date", t("Fecha")], "©ART": ["person", t("Artista")], "©aut": ["person", t("Autor")],
  "©cpy": ["person", t("Derechos")], cprt: ["person", t("Derechos")], "©alb": ["other", t("Álbum")], "©wrt": ["person", t("Compositor")],
  encoder: ["device", t("Programa")], creation_time: ["date", t("Grabado")], make: ["device", t("Marca")], model: ["device", t("Modelo")], software: ["device", t("Programa")], creationdate: ["date", t("Grabado")], author: ["person", t("Autor")],
  artist: ["person", t("Artista")], title: ["other", t("Título")], description: ["other", t("Descripción")], comment: ["other", t("Comentario")], copyright: ["person", t("Derechos")],
  "com.android.version": ["device", t("Versión de Android")], "com.android.manufacturer": ["device", t("Marca")], "com.android.model": ["device", t("Modelo")],
};
function name(entries: Entry[], key: string, value: string): void {
  if (key === "©xyz" || key === "location" || /location\.ISO6709$/.test(key)) {
    const [, lat, lon, height] = /^([+-][\d.]+)([+-][\d.]+)([+-][\d.]+)?/.exec(value) ?? [];
    notePlace(entries, t("Coordenadas"), Number(lat), Number(lon));
    if (height && Number(height)) note(entries, "place", t("Altura"), `${Math.round(Number(height))} m`);
    return;
  }
  const known = NAMES[key] ?? NAMES[key.replace(/^com\.apple\.quicktime\./, "")];
  if (known) note(entries, known[0], known[1], known[0] === "date" ? when(value) : value);
  else note(entries, "other", key.replace(/^com\.apple\.quicktime\./, ""), value);
}

function readList(bytes: Uint8Array, meta: Box, entries: Entry[]): void {
  const inside = boxes(bytes, metaBody(bytes, meta), meta.end);
  const view = viewOf(bytes);
  const keys: string[] = [];
  const keyBox = inside.find((box) => box.type === "keys");
  if (keyBox) for (const key of boxes(bytes, keyBox.body + 8, keyBox.end)) keys.push(text(bytes.subarray(key.body, key.end)));
  const list = inside.find((box) => box.type === "ilst");
  if (!list) return;
  for (const item of boxes(bytes, list.body, list.end)) {
    const data = boxes(bytes, item.body, item.end).find((box) => box.type === "data");
    if (!data) continue;
    const type = view.getUint32(data.body);
    const key = keys[view.getUint32(item.start + 4) - 1] ?? item.type;
    if (type === 1) name(entries, key, text(bytes.subarray(data.body + 8, data.end)));
    else if (key === "covr") note(entries, "other", t("Portada"), t("Una imagen guardada dentro"));
  }
}

/** Read and blank, in place, everything under "moov" that is not needed to play. */
export function readMovie(moov: Uint8Array, entries: Entry[]): void {
  const view = viewOf(moov);
  const blank = (box: Box) => {
    moov.fill(0, box.body, box.end);
    moov.set([0x66, 0x72, 0x65, 0x65], box.start + 4); // "free"
  };
  const walk = (from: number, to: number) => {
    for (const box of boxes(moov, from, to)) {
      if (["moov", "trak", "mdia", "minf", "stbl"].includes(box.type)) walk(box.body, box.end);
      else if (box.type === "mvhd" || box.type === "tkhd" || box.type === "mdhd") {
        const long = moov[box.body] === 1;
        const made = long ? Number(view.getBigUint64(box.body + 4)) : view.getUint32(box.body + 4);
        // Seconds since 1904.
        const date = new Date((made - 2_082_844_800) * 1000);
        if (made > 2_082_844_800 && Number.isFinite(date.getTime())) {
          note(entries, "date", t("Creado"), `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`);
        }
        moov.fill(0, box.body + 4, box.body + (long ? 20 : 12));
      } else if (box.type === "udta") {
        for (const item of boxes(moov, box.body, box.end)) {
          if (item.type === "meta") readList(moov, item, entries);
          else if (item.type === "loci") {
            const start = moov.indexOf(0, item.body + 6) + 2;
            notePlace(entries, t("Coordenadas"), view.getInt32(start + 4) / 65536, view.getInt32(start) / 65536);
          } else if (item.type.startsWith("©") && item.end - item.body > 4) {
            const size = view.getUint16(item.body);
            name(entries, item.type, text(moov.subarray(item.body + 4, Math.min(item.end, item.body + 4 + size))));
          } else if (NAMES[item.type]) name(entries, item.type, text(moov.subarray(item.body + 6, item.end)).replace(/\0/g, ""));
        }
        blank(box);
      } else if (box.type === "meta") {
        readList(moov, box, entries);
        blank(box);
      } else if (box.type === "uuid") blank(box);
      else if (box.type === "stsd") {
        const kind = ascii(moov, box.body + 12, 4);
        if (kind === "gpmd" || kind === "camm") note(entries, "place", t("Recorrido GPS"), t("Una pista con posiciones y sensores de la cámara"));
      }
    }
  };
  walk(0, moov.length);
}

/** Videos can weigh gigabytes, so only the index is read into memory. */
export async function movieReport(file: Blob, kind: string): Promise<Report> {
  const entries: Entry[] = [];
  const parts: (Blob | Uint8Array)[] = [];
  let from = 0;
  let index = false;
  for (let at = 0; at + 8 <= file.size; ) {
    const head = new Uint8Array(await file.slice(at, at + 16).arrayBuffer());
    const view = viewOf(head);
    const type = ascii(head, 4, 4);
    let size = view.getUint32(0);
    if (size === 1 && head.length === 16) size = Number(view.getBigUint64(8));
    else if (size === 0) size = file.size - at;
    if (size < 8 || at + size > file.size) break;
    if (["moov", "uuid", "udta", "meta"].includes(type) && size < 200e6) {
      const body = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
      if (type === "moov") index = true;
      else if (type === "uuid") readXmp(text(body), entries);
      if (type === "moov") readMovie(body, entries);
      else {
        // The same length, so nothing else in the file moves.
        body.fill(0, 8 + (view.getUint32(0) === 1 ? 8 : 0));
        body.set([0x66, 0x72, 0x65, 0x65], 4);
      }
      parts.push(file.slice(from, at), body);
      from = at + size;
    }
    at += size;
  }
  if (!index) return { kind, entries: [], clean: null, note: t("El archivo está incompleto y no pudimos leerlo.") };
  const track = entries.some((entry) => entry.name === t("Recorrido GPS"));
  return {
    kind,
    entries,
    // That track sits among the images: a copy that still holds it would not be clean.
    clean: track ? null : blobOf([...parts, file.slice(from)], file.type),
    note: track ? t("Este video lleva una pista GPS que todavía no sabemos quitar.") : undefined,
  };
}

/** HEIC and AVIF: find the hidden items and overwrite them where they are. */
export function readHeif(source: Uint8Array): { entries: Entry[]; parts: Uint8Array[]; whole: boolean } {
  const bytes = source.slice();
  const view = viewOf(bytes);
  const entries: Entry[] = [];
  let whole = true;
  const meta = boxes(bytes).find((box) => box.type === "meta");
  const inside = meta ? boxes(bytes, metaBody(bytes, meta), meta.end) : [];
  const info = inside.find((box) => box.type === "iinf");
  const places = inside.find((box) => box.type === "iloc");
  if (!info || !places) return { entries, parts: [bytes], whole: false };

  const hidden = new Map<number, "exif" | "xmp" | "c2pa">();
  for (const item of boxes(bytes, info.body + (bytes[info.body] ? 8 : 6), info.end)) {
    const version = bytes[item.body];
    if (item.type !== "infe" || version < 2) continue;
    const wide = version === 3 ? 2 : 0;
    const id = wide ? view.getUint32(item.body + 4) : view.getUint16(item.body + 4);
    const type = ascii(bytes, item.body + 8 + wide, 4);
    if (type === "Exif") hidden.set(id, "exif");
    else if (type === "mime") hidden.set(id, /rdf\+xml/.test(text(bytes.subarray(item.body, item.end))) ? "xmp" : "c2pa");
  }

  const version = bytes[places.body];
  const sizes = view.getUint16(places.body + 4);
  const [offsetSize, lengthSize, baseSize, indexSize] = [12, 8, 4, 0].map((shift) => (sizes >> shift) & 15);
  let at = places.body + 6;
  const read = (size: number) => {
    const value = size === 8 ? Number(view.getBigUint64(at)) : size === 4 ? view.getUint32(at) : size === 2 ? view.getUint16(at) : 0;
    at += size;
    return value;
  };
  const count = read(version === 2 ? 4 : 2);
  for (let index = 0; index < count; index++) {
    const id = read(version === 2 ? 4 : 2);
    const way = version ? read(2) & 15 : 0;
    read(2);
    const base = read(baseSize);
    const extents = read(2);
    const kind = hidden.get(id);
    for (let extent = 0; extent < extents; extent++) {
      if (version) read(indexSize);
      const start = base + read(offsetSize);
      const length = read(lengthSize);
      if (!kind) continue;
      if (way || extents > 1 || start + length > bytes.length) {
        whole = false;
        continue;
      }
      const body = bytes.slice(start, start + length);
      if (kind === "exif") {
        const skip = 4 + viewOf(body).getUint32(0);
        readExif(body.slice(skip + (starts(body, "Exif\0", skip) ? 6 : 0)), entries);
        bytes.fill(0, start, start + length);
        // An upright block: these formats turn the photo elsewhere.
        const empty = uprightExif(1);
        if (length >= empty.length + 4) bytes.set(empty, start + 4);
      } else {
        if (kind === "xmp") readXmp(text(body), entries);
        else note(entries, "other", t("Credenciales de contenido"), t("Un registro firmado de cómo se hizo la imagen"));
        bytes.fill(0x20, start, start + length);
      }
    }
  }
  return { entries, parts: [bytes], whole };
}
