import { ascii, note, notePlace, starts, text, viewOf, when, type Entry, type Group } from "./bytes";

const TAGS: Record<number, [Group, string]> = {
  0x010e: ["other", "Descripción"], 0x010f: ["device", "Marca"], 0x0110: ["device", "Modelo"], 0x0131: ["device", "Programa"],
  0x0132: ["date", "Modificada"], 0x013b: ["person", "Autor"], 0x8298: ["person", "Derechos"],
  0x9003: ["date", "Tomada"], 0x9004: ["date", "Digitalizada"], 0x9011: ["date", "Zona horaria"], 0x9286: ["other", "Comentario"],
  0xa420: ["device", "Identificador único"], 0xa430: ["person", "Dueño de la cámara"], 0xa431: ["device", "Número de serie"],
  0xa433: ["device", "Marca del lente"], 0xa434: ["device", "Lente"], 0xa435: ["device", "Serie del lente"],
  0x829a: ["other", "Exposición"], 0x829d: ["other", "Apertura"], 0x8827: ["other", "ISO"], 0x920a: ["other", "Distancia focal"],
  0x9c9b: ["other", "Título"], 0x9c9c: ["other", "Comentario"], 0x9c9d: ["person", "Autor"], 0x9c9e: ["other", "Palabras clave"], 0x9c9f: ["other", "Asunto"],
};
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

/** Read EXIF. `tiff` starts at its "II" or "MM" mark. Returns the orientation, 1 when upright. */
export function readExif(tiff: Uint8Array, entries: Entry[]): number {
  if (tiff.length < 8) return 1;
  const view = viewOf(tiff);
  const little = starts(tiff, "II");
  if ((!little && !starts(tiff, "MM")) || view.getUint16(2, little) !== 42) return 1;

  type Field = { type: number; count: number; at: number; size: number };
  const table = (at: number): { fields: Map<number, Field>; next: number } => {
    const fields = new Map<number, Field>();
    if (at < 8 || at + 2 > tiff.length) return { fields, next: 0 };
    const count = view.getUint16(at, little);
    for (let index = 0; index < count; index++) {
      const from = at + 2 + index * 12;
      if (from + 12 > tiff.length) return { fields, next: 0 };
      const type = view.getUint16(from + 2, little);
      const many = view.getUint32(from + 4, little);
      const size = many * (SIZES[type] ?? 0);
      const place = size <= 4 ? from + 8 : view.getUint32(from + 8, little);
      if (size && place + size <= tiff.length) fields.set(view.getUint16(from, little), { type, count: many, at: place, size });
    }
    const end = at + 2 + count * 12;
    return { fields, next: end + 4 <= tiff.length ? view.getUint32(end, little) : 0 };
  };
  const number = ({ type, at, count }: Field, index = 0): number => {
    if (index >= count) return NaN;
    if (type === 3) return view.getUint16(at + index * 2, little);
    if (type === 4) return view.getUint32(at + index * 4, little);
    if (type === 5) return view.getUint32(at + index * 8, little) / view.getUint32(at + index * 8 + 4, little);
    if (type === 10) return view.getInt32(at + index * 8, little) / view.getInt32(at + index * 8 + 4, little);
    return tiff[at + index];
  };
  // The standard says ASCII, but cameras and editors write UTF-8.
  const words = (field: Field): string => text(tiff.subarray(field.at, field.at + field.size)).split("\0")[0].trim();
  const say = (tag: number, field: Field) => {
    const [group, name] = TAGS[tag];
    if (tag === 0x829a) {
      const time = number(field);
      return note(entries, group, name, time > 0 ? (time < 0.5 ? `1/${Math.round(1 / time)} s` : `${time} s`) : "");
    }
    if (tag === 0x829d) return note(entries, group, name, number(field) > 0 ? `f/${Math.round(number(field) * 10) / 10}` : "");
    if (tag === 0x920a) return note(entries, group, name, number(field) > 0 ? `${Math.round(number(field) * 10) / 10} mm` : "");
    if (tag === 0x8827) return note(entries, group, name, number(field));
    // Windows keeps its own copy of some fields as UTF-16.
    if (tag >= 0x9c9b && tag <= 0x9c9f) return note(entries, group, name, text(tiff.subarray(field.at, field.at + field.size), "utf-16le").split("\0")[0]);
    if (tag === 0x9286) {
      const wide = starts(tiff, "UNICODE", field.at);
      const body = tiff.subarray(field.at + 8, field.at + field.size);
      return note(entries, group, name, field.size > 8 ? text(body, wide ? (little ? "utf-16le" : "utf-16be") : "utf-8").replace(/\0+/g, "") : "");
    }
    note(entries, group, name, group === "date" ? when(words(field)) : words(field));
  };

  const main = table(view.getUint32(4, little));
  const inner = main.fields.has(0x8769) ? table(number(main.fields.get(0x8769)!)).fields : new Map<number, Field>();
  for (const [tag, field] of [...main.fields, ...inner]) if (TAGS[tag]) say(tag, field);
  if (inner.has(0x927c)) note(entries, "device", "Datos propios del fabricante", `${inner.get(0x927c)!.size.toLocaleString("es-MX")} bytes sin descifrar`);

  const place = main.fields.get(0x8825);
  if (place) {
    const gps = table(number(place)).fields;
    const degrees = (tag: number) => {
      const field = gps.get(tag);
      const mark = gps.get(tag - 1);
      if (!field || field.count < 3) return NaN;
      const seconds = number(field, 2);
      const value = number(field) + number(field, 1) / 60 + (Number.isFinite(seconds) ? seconds : 0) / 3600;
      return mark && /[SW]/i.test(words(mark)) ? -value : value;
    };
    notePlace(entries, "Coordenadas", degrees(2), degrees(4));
    const height = gps.get(6);
    if (height && Number.isFinite(number(height))) {
      const below = gps.get(5) && number(gps.get(5)!) === 1;
      note(entries, "place", "Altura", `${below ? "-" : ""}${Math.round(number(height))} m`);
    }
    const day = gps.get(0x1d);
    if (day) note(entries, "date", "Fecha del GPS", when(words(day)));
  }
  if (main.next && table(main.next).fields.has(0x0201)) note(entries, "other", "Miniatura", "Una copia pequeña de la foto, a veces de antes de recortarla");
  const turn = main.fields.get(0x0112);
  const orientation = turn ? number(turn) : 1;
  return orientation >= 1 && orientation <= 8 ? orientation : 1;
}

/** An EXIF block that says only which way is up. */
export function uprightExif(orientation: number): Uint8Array {
  return new Uint8Array([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);
}

const XMP: [string, Group, string][] = [
  ["dc:creator", "person", "Autor"], ["dc:rights", "person", "Derechos"], ["photoshop:Credit", "person", "Crédito"], ["photoshop:AuthorsPosition", "person", "Puesto"],
  ["xmpRights:Owner", "person", "Dueño"], ["photoshop:City", "place", "Ciudad"], ["photoshop:State", "place", "Estado"],
  ["photoshop:Country", "place", "País"], ["Iptc4xmpCore:Location", "place", "Lugar"], ["xmp:CreateDate", "date", "Creado"],
  ["xmp:ModifyDate", "date", "Modificado"], ["photoshop:DateCreated", "date", "Creado"], ["xmp:CreatorTool", "device", "Programa"],
  ["pdf:Producer", "device", "Generado con"], ["aux:SerialNumber", "device", "Número de serie"], ["aux:Lens", "device", "Lente"],
  ["dc:title", "other", "Título"], ["dc:description", "other", "Descripción"], ["dc:subject", "other", "Palabras clave"], ["pdf:Keywords", "other", "Palabras clave"],
];
const plainXml = (value: string): string =>
  value.replace(/<\/rdf:li>\s*<rdf:li[^>]*>/g, ", ").replace(/<[^>]*>/g, "").replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, code: string) => {
    const known: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
    if (known[code]) return known[code];
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point < 0x110000 ? String.fromCodePoint(point) : "";
  });
/** One element or attribute of an XML text. Name spaces are matched by their usual prefix. */
export function field(xml: string, name: string): string {
  const inside = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml);
  const found = inside ?? new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(xml) ?? new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`).exec(xml);
  return found ? plainXml(found[1]).trim() : "";
}

export function readXmp(xml: string, entries: Entry[]): void {
  for (const [name, group, label] of XMP) {
    const value = field(xml, name);
    note(entries, group, label, group === "date" ? when(value) : value);
  }
  const angle = (value: string) => {
    const [, degrees, minutes, side] = /^(\d+),([\d.]+)(?:,[\d.]+)?([NSEW])$/i.exec(value) ?? [];
    return degrees ? (Number(degrees) + Number(minutes) / 60) * (/[SW]/i.test(side) ? -1 : 1) : NaN;
  };
  notePlace(entries, "Coordenadas", angle(field(xml, "exif:GPSLatitude")), angle(field(xml, "exif:GPSLongitude")));
  if (/trainedAlgorithmicMedia/i.test(xml)) note(entries, "other", "Hecha con IA", "El archivo dice que la generó una IA");
  const steps = xml.match(/stEvt:action/g)?.length ?? 0;
  if (steps) note(entries, "other", "Historial de edición", `${steps} pasos guardados`);
}

const IPTC: Record<number, [Group, string]> = {
  5: ["other", "Título"], 25: ["other", "Palabra clave"], 55: ["date", "Fecha"], 80: ["person", "Autor"], 85: ["person", "Puesto"],
  90: ["place", "Ciudad"], 92: ["place", "Lugar"], 95: ["place", "Estado"], 101: ["place", "País"], 110: ["person", "Crédito"],
  116: ["person", "Derechos"], 120: ["other", "Descripción"], 122: ["person", "Redacción"],
};
/** The press fields that Photoshop writes in a JPEG. */
export function readIptc(bytes: Uint8Array, entries: Entry[]): void {
  const view = viewOf(bytes);
  for (let at = 0; at + 12 <= bytes.length && ascii(bytes, at, 4) === "8BIM"; ) {
    const id = view.getUint16(at + 4);
    const name = 1 + bytes[at + 6];
    const body = at + 6 + name + (name % 2);
    if (body + 4 > bytes.length) return;
    const size = view.getUint32(body);
    if (id === 0x0404) {
      const end = Math.min(bytes.length, body + 4 + size);
      for (let from = body + 4; from + 5 <= end && bytes[from] === 0x1c; ) {
        const length = view.getUint16(from + 3);
        const known = bytes[from + 1] === 2 ? IPTC[bytes[from + 2]] : undefined;
        if (known) note(entries, known[0], known[1], text(bytes.subarray(from + 5, Math.min(end, from + 5 + length))));
        from += 5 + length;
      }
    }
    at = body + 4 + size + (size % 2);
  }
}
