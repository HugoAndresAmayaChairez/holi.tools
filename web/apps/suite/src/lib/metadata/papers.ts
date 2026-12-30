import { count, t } from "../i18n";
import { strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { blobOf, note, starts, text, when, type Entry, type Report } from "./bytes";
import { readJpeg, readPng } from "./photo";
import { field, readXmp } from "./tags";

const OFFICE: [string, Entry["group"], string][] = [
  ["dc:creator", "person", t("Autor")], ["cp:lastModifiedBy", "person", t("Última persona que lo editó")], ["Manager", "person", t("Responsable")], ["Company", "person", t("Empresa")],
  ["dcterms:created", "date", t("Creado")], ["dcterms:modified", "date", t("Modificado")], ["cp:lastPrinted", "date", t("Impreso")], ["Application", "device", t("Programa")],
  ["Template", "other", t("Plantilla")], ["dc:title", "other", t("Título")], ["dc:subject", "other", t("Asunto")], ["cp:keywords", "other", t("Palabras clave")],
  ["dc:description", "other", t("Comentarios")], ["cp:revision", "other", t("Veces guardado")],
  ["meta:initial-creator", "person", t("Autor")], ["dc:date", "date", t("Modificado")], ["meta:creation-date", "date", t("Creado")], ["meta:generator", "device", t("Programa")], ["meta:printed-by", "person", t("Impreso por")],
];
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const EMPTY: Record<string, string> = {
  "docProps/core.xml": `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>`,
  "docProps/app.xml": `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>`,
  "docProps/custom.xml": `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"/>`,
  "meta.xml": `${HEAD}<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2"><office:meta/></office:document-meta>`,
};
/** People named in comments and tracked changes. */
const SIGNED = /(\s(?:w:author|w:initials|userId|providerId|displayName|initials|name)=")([^"]*)(")/g;
const PEOPLE = /^(word\/(document|comments|people|footnotes|endnotes|header\d*|footer\d*)\.xml|ppt\/commentAuthors\.xml|ppt\/authors\.xml|xl\/persons\/.*\.xml)$/;

export function officeReport(bytes: Uint8Array, kind: string, type: string): Report {
  const entries: Entry[] = [];
  const files = unzipSync(bytes);
  const out: Zippable = {};
  const people = new Set<string>();
  let photos = 0;
  for (const [path, body] of Object.entries(files)) {
    if (path.endsWith("/")) continue;
    let next: Uint8Array | null = body;
    if (EMPTY[path]) {
      const xml = text(body);
      for (const [key, group, label] of OFFICE) {
        const value = field(xml, key);
        note(entries, group, label, group === "date" ? when(value).slice(0, 16) : value);
      }
      const extra = [...xml.matchAll(/<property [^>]*name="([^"]*)"[^>]*>([\s\S]*?)<\/property>/g)];
      for (const [, label, value] of extra) note(entries, "other", label, value.replace(/<[^>]*>/g, ""));
      next = strToU8(EMPTY[path]);
    } else if (/^docProps\/thumbnail\./.test(path)) {
      note(entries, "other", t("Miniatura"), t("Una imagen de la primera página"));
      next = null;
    } else if (path === "_rels/.rels") {
      next = strToU8(text(body).replace(/<Relationship [^>]*metadata\/thumbnail[^>]*\/>/g, ""));
    } else if (PEOPLE.test(path)) {
      const xml = text(body);
      // In Word's own text only the "w:" names are people; elsewhere the file is just a list of them.
      const list = !path.startsWith("word/") || path === "word/people.xml";
      const made = xml.replace(SIGNED, (all, before: string, who: string, after: string) => {
        const word = before.includes("w:author") || before.includes("w:initials");
        if (!word && !list) return all;
        if (!/initials|userId|providerId/.test(before) && who) people.add(who);
        return `${before}${/initials/.test(before) ? "A" : /providerId/.test(before) ? "None" : t("Autor")}${after}`;
      });
      if (made !== xml) next = strToU8(made);
    } else if (/\.(jpe?g|png)$/i.test(path)) {
      try {
        const photo = body[0] === 0xff ? readJpeg(body) : starts(body, "PNG", 1) ? readPng(body) : null;
        if (photo?.entries.length) {
          photos++;
          const place = photo.entries.find((entry) => entry.at);
          if (place) note(entries, "place", t("Coordenadas de una foto"), place.value, place.at);
          next = new Uint8Array(photo.parts.reduce((sum, part) => sum + part.length, 0));
          let at = 0;
          for (const part of photo.parts) {
            next.set(part, at);
            at += part.length;
          }
        }
      } catch {
        // A damaged picture stays as it was.
      }
    }
    // "mimetype" must come first and unpacked in OpenDocument files.
    if (next) out[path] = [next, { level: path === "mimetype" || /\.(jpe?g|png|gif|mp4)$/i.test(path) ? 0 : 6, mtime: new Date(1980, 0, 2) }];
  }
  people.delete("Autor");
  people.delete("Author");
  if (people.size) note(entries, "person", t("Personas en cambios y comentarios"), [...people].join(", "));
  if (photos) note(entries, "other", t("Fotos con datos"), count(photos, "{0} foto lleva sus propios datos dentro", "{0} fotos llevan sus propios datos dentro"));
  return { kind, entries, clean: blobOf([zipSync(out)], type) };
}

const NOTES = new Set(["Text", "FreeText", "Highlight", "Underline", "StrikeOut", "Squiggly", "Ink", "Stamp", "Line", "Square", "Circle", "Polygon", "PolyLine", "Caret", "Popup", "FileAttachment"]);

export async function pdfReport(bytes: Uint8Array): Promise<Report> {
  const kind = "PDF";
  const lib = await import("pdf-lib");
  const { PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFStream, PDFString } = lib;
  let pdf: Awaited<ReturnType<typeof lib.PDFDocument.load>>;
  try {
    pdf = await lib.PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (error) {
    const locked = /encrypted/i.test(String(error));
    return { kind, entries: [], clean: null, note: locked ? t("Este PDF tiene contraseña o permisos. Quítalos y vuelve a abrirlo.") : t("El PDF está dañado y no pudimos leerlo.") };
  }
  const entries: Entry[] = [];
  const { context } = pdf;
  const say = (value: unknown) => (value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "");
  const labels: Record<string, [Entry["group"], string]> = {
    Author: ["person", t("Autor")], Company: ["person", t("Empresa")], Creator: ["device", t("Programa")], Producer: ["device", t("Generado con")], CreationDate: ["date", t("Creado")],
    ModDate: ["date", t("Modificado")], Title: ["other", t("Título")], Subject: ["other", t("Asunto")], Keywords: ["other", t("Palabras clave")],
  };
  const info = context.trailerInfo.Info;
  const facts = context.lookup(info);
  if (facts instanceof PDFDict) {
    for (const [key, value] of facts.entries()) {
      const word = say(context.lookup(value));
      const [group, label] = labels[key.decodeText()] ?? ["other", key.decodeText()];
      note(entries, group, label, group === "date" ? word.replace(/^D:(\d{4})(\d\d)(\d\d)(\d\d)(\d\d).*/, "$1-$2-$3 $4:$5") : word);
    }
  }
  if (info instanceof PDFRef) context.delete(info);
  delete context.trailerInfo.Info;

  let signed = false;
  const people = new Set<string>();
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const dict = object instanceof PDFStream ? object.dict : object instanceof PDFDict ? object : null;
    if (!dict) continue;
    const type = String(dict.get(PDFName.of("Type")) ?? "");
    const subtype = String(dict.get(PDFName.of("Subtype")) ?? "").slice(1);
    if (object instanceof PDFRawStream && type === "/Metadata") {
      try {
        readXmp(text(lib.decodePDFRawStream(object).decode()), entries);
      } catch {
        note(entries, "other", t("Datos XMP"), t("Un bloque que no se pudo descifrar"));
      }
      context.delete(ref);
      continue;
    }
    if (type === "/Sig" || dict.get(PDFName.of("ByteRange"))) signed = true;
    dict.delete(PDFName.of("Metadata"));
    dict.delete(PDFName.of("PieceInfo"));
    dict.delete(PDFName.of("LastModified"));
    if (NOTES.has(subtype) && dict.get(PDFName.of("T"))) {
      people.add(say(context.lookup(dict.get(PDFName.of("T")))));
      dict.delete(PDFName.of("T"));
    }
    if (object instanceof PDFRawStream && String(dict.get(PDFName.of("Filter"))) === "/DCTDecode") {
      try {
        const photo = readJpeg(object.contents, false);
        if (!photo.entries.length) continue;
        const place = photo.entries.find((entry) => entry.at);
        if (place) note(entries, "place", t("Coordenadas de una foto"), place.value, place.at);
        note(entries, "other", t("Fotos con datos"), t("Alguna foto del PDF lleva sus propios datos dentro"));
        const size = photo.parts.reduce((sum, part) => sum + part.length, 0);
        const body = new Uint8Array(size);
        let at = 0;
        for (const part of photo.parts) {
          body.set(part, at);
          at += part.length;
        }
        context.assign(ref, PDFRawStream.of(dict, body));
      } catch {
        // A damaged picture stays as it was.
      }
    }
  }
  people.delete("");
  if (people.size) note(entries, "person", t("Personas en los comentarios"), [...people].join(", "));
  return {
    kind,
    entries,
    clean: blobOf([await pdf.save({ addDefaultPage: false, updateFieldAppearances: false })], "application/pdf"),
    note: signed ? t("Tiene una firma digital: la copia limpia ya no será válida como firmada.") : undefined,
  };
}
