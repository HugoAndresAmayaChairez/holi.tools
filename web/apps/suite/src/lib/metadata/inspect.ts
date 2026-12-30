import { t } from "../i18n";
import { ascii, blobOf, note, starts, text, viewOf, type Entry, type Report } from "./bytes";
import { movieReport, readHeif } from "./boxes";
import { officeReport, pdfReport } from "./papers";
import { photoReport, readJpeg, readPng, readWebp } from "./photo";

const FRAMES: Record<string, [Entry["group"], string]> = {
  TIT2: ["other", t("Título")], TPE1: ["person", t("Artista")], TPE2: ["person", t("Artista del álbum")], TCOM: ["person", t("Compositor")], TALB: ["other", t("Álbum")],
  TYER: ["date", t("Año")], TDRC: ["date", t("Fecha")], TCOP: ["person", t("Derechos")], TENC: ["person", t("Codificado por")], TSSE: ["device", t("Programa")], TOWN: ["person", t("Dueño")],
};
async function mp3Report(file: Blob): Promise<Report> {
  const entries: Entry[] = [];
  let start = 0;
  let end = file.size;
  const small = (bytes: Uint8Array, at: number) => (bytes[at] << 21) | (bytes[at + 1] << 14) | (bytes[at + 2] << 7) | bytes[at + 3];
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (starts(head, "ID3")) {
    start = 10 + small(head, 6) + (head[5] & 16 ? 10 : 0);
    const bytes = new Uint8Array(await file.slice(0, start).arrayBuffer());
    const view = viewOf(bytes);
    for (let at = 10; at + 10 < bytes.length && bytes[at]; ) {
      const id = ascii(bytes, at, 4);
      const size = head[3] === 4 ? small(bytes, at + 4) : view.getUint32(at + 4);
      const body = bytes.subarray(at + 10, at + 10 + size);
      const encoding = ["latin1", "utf-16", "utf-16be", "utf-8"][body[0]] ?? "latin1";
      if (FRAMES[id]) note(entries, FRAMES[id][0], FRAMES[id][1], text(body.subarray(1), encoding).replace(/\0+/g, " "));
      else if (id === "APIC") note(entries, "other", t("Portada"), t("Una imagen guardada dentro"));
      else if (id === "COMM") note(entries, "other", t("Comentario"), text(body.subarray(4), encoding).replace(/\0+/g, " "));
      else if (id === "PRIV" || id === "GEOB" || id === "UFID") note(entries, "device", t("Datos privados del programa"), text(body.subarray(0, 40), "latin1").split("\0")[0]);
      at += 10 + size;
    }
  }
  const tail = new Uint8Array(await file.slice(Math.max(0, end - 128)).arrayBuffer());
  if (starts(tail, "TAG")) {
    const labels: [number, Entry["group"], string][] = [[3, "other", t("Título")], [33, "person", t("Artista")], [63, "other", t("Álbum")]];
    for (const [at, group, label] of labels) note(entries, group, label, text(tail.subarray(at, at + 30), "latin1").split("\0")[0]);
    end -= 128;
  }
  return { kind: "MP3", entries, clean: blobOf([file.slice(start, end)], "audio/mpeg") };
}

const OFFICE: [string, string][] = [["word/", t("Documento de Word")], ["xl/", t("Hoja de Excel")], ["ppt/", t("Presentación de PowerPoint")]];

async function read(file: Blob): Promise<Report> {
  const head = new Uint8Array(await file.slice(0, 1100).arrayBuffer());
  const all = async () => new Uint8Array(await file.arrayBuffer());
  if (head[0] === 0xff && head[1] === 0xd8) return photoReport(t("Foto JPG"), "image/jpeg", readJpeg(await all()));
  if (starts(head, "PNG\r\n", 1)) return photoReport(t("Imagen PNG"), "image/png", readPng(await all()));
  if (starts(head, "RIFF") && starts(head, "WEBP", 8)) return photoReport(t("Imagen WebP"), "image/webp", readWebp(await all()));
  if (text(head, "latin1").includes("%PDF-")) return pdfReport(await all());
  if (starts(head, "ID3") || (head[0] === 0xff && (head[1] & 0xe6) === 0xe2)) return mp3Report(file);
  if (starts(head, "ftyp", 4)) {
    const brand = ascii(head, 8, 4);
    if (/^(heic|heix|hevc|heim|heis|mif1|msf1|avif|avis)/.test(brand)) {
      const made = readHeif(await all());
      const kind = brand.startsWith("avi") ? t("Imagen AVIF") : t("Foto HEIC");
      return { kind, entries: made.entries, clean: made.whole ? blobOf(made.parts, file.type) : null, note: made.whole ? undefined : t("Esta variante guarda datos en un lugar que todavía no leemos.") };
    }
    return movieReport(file, brand === "qt  " ? t("Video MOV") : /^M4A/.test(brand) ? t("Audio M4A") : t("Video MP4"));
  }
  if (starts(head, "moov", 4) || starts(head, "wide", 4)) return movieReport(file, t("Video MOV"));
  if (starts(head, "PK\x03\x04")) {
    const bytes = await all();
    // The names of a ZIP's files are in plain sight, so this needs no unpacking.
    const names = text(bytes.subarray(Math.max(0, bytes.length - 200_000)), "latin1");
    const known = OFFICE.find(([folder]) => names.includes(folder));
    if (known && names.includes("[Content_Types].xml")) return officeReport(bytes, known[1], file.type);
    if (/mimetypeapplication\/vnd\.oasis\.opendocument/.test(text(head, "latin1"))) return officeReport(bytes, t("Documento de LibreOffice"), file.type);
  }
  return { kind: "", entries: [], clean: null, note: t("Todavía no sabemos revisar este tipo de archivo.") };
}

/** Read a file, make its clean copy, and read that copy again to be sure. */
export async function inspect(file: Blob): Promise<Report & { left: Entry[] }> {
  let report: Report;
  try {
    report = await read(file);
  } catch (error) {
    console.error(error);
    return { kind: "", entries: [], clean: null, note: t("El archivo está dañado o incompleto y no pudimos leerlo."), left: [] };
  }
  if (!report.clean) return { ...report, left: report.entries };
  const again = await read(report.clean);
  return { ...report, left: again.entries };
}
