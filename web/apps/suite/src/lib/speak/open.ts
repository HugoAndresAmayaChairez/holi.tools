import { strFromU8, unzipSync } from "fflate";
import { KINDS } from "./kinds";

export class OpenError extends Error {
  constructor(public trouble: "kind" | "broken" | "locked" | "scan" | "empty") {
    super(trouble);
  }
}
export interface Book {
  /** Only in a PDF, where the person can choose which ones to hear. */
  pages: number;
  read(from: number, to: number, progress: (share: number) => void): Promise<string>;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const clean = (xml: string) =>
  xml.replace(/<[^>]*>/g, "").replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, ten, hex, name) => (ten || hex ? String.fromCodePoint(ten ? Number(ten) : parseInt(hex, 16)) : ENTITIES[name] ?? all));
/** Paragraphs of a Word or OpenDocument file. */
export function office(xml: string): string {
  const word = xml.includes("<w:body");
  const paragraphs = word
    ? xml.replace(/<w:(del|moveFrom|txbxContent|instrText|pict)\b(?:[^>]*[^/])?>[\s\S]*?<\/w:\1>/g, "").replace(/<w:(?:tab|br|cr)\b[^>]*\/>/g, "<w:t> </w:t>").split(/<\/w:p>/)
        .map((paragraph) => [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(([, text]) => clean(text)).join(""))
    : xml.replace(/^[\s\S]*?<office:body>/, "").replace(/<(text:tracked-changes|office:annotation|text:note-citation)\b[\s\S]*?<\/\1>/g, "").replace(/<text:(?:s|tab|line-break)\b[^>]*\/>/g, " ").split(/<\/text:(?:p|h)>/).map(clean);
  return paragraphs.map((paragraph) => paragraph.trim()).filter(Boolean).join("\n\n");
}
function decode(bytes: ArrayBuffer): string {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (head[0] === 0xff && head[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Old Notepad files.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
const single = (text: string): Book => {
  if (!text.trim()) throw new OpenError("empty");
  return { pages: 0, read: async () => text };
};

export async function openBook(file: File): Promise<Book> {
  const end = /\.\w+$/.exec(file.name.toLowerCase())?.[0] ?? "";
  if (end === ".pdf" || file.type === "application/pdf") return openPdf(file);
  if (end === ".docx" || end === ".odt") {
    let xml: string;
    try {
      const path = end === ".odt" ? "content.xml" : "word/document.xml";
      xml = strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: ({ name }) => name === path })[path]);
    } catch (error) {
      console.error(error);
      throw new OpenError("broken");
    }
    return single(office(xml));
  }
  if (KINDS.includes(end) || file.type.startsWith("text/")) return single(decode(await file.arrayBuffer()).replace(/\r\n?/g, "\n"));
  throw new OpenError("kind");
}
async function openPdf(file: File): Promise<Book> {
  const [{ countPages, wordsOf }, { flow }] = await Promise.all([import("../pdf/view"), import("./flow")]);
  const view = { id: `speak ${crypto.randomUUID()}`, blob: file };
  let pages: number;
  try {
    pages = await countPages(view);
  } catch (error) {
    throw new OpenError((error as Error)?.name === "PasswordException" ? "locked" : "broken");
  }
  const known: Awaited<ReturnType<typeof wordsOf>> = [];
  return {
    pages,
    async read(from, to, progress) {
      const missing = [];
      for (let page = from; page <= to; page++) if (!known[page - 1]) missing.push(page - 1);
      for (const [at, page] of missing.entries()) {
        [known[page]] = await wordsOf(view, 1, () => undefined, page);
        progress((at + 1) / missing.length);
      }
      const words = known.slice(from - 1, to);
      // A few loose letters are the stamp of a scanner, not a text.
      if (words.flat().reduce((sum, word) => sum + word.text.length, 0) < words.length * 12) throw new OpenError("scan");
      return flow(words);
    },
  };
}
