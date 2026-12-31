import { countWords, fromText, unlabel, type Block, type Notice, type Paper } from "./blocks";
import { HERE, LANG } from "../i18n";
import type { WordFile } from "./word";

export type Trouble = "old-word" | "kind" | "empty" | "broken" | "locked" | "password";
export class PaperTrouble extends Error {
  constructor(public why: Trouble) {
    super(why);
  }
}
export interface Opened extends Paper {
  source: WordFile | null;
}
export type Progress = (step: "read" | "scan", done: number, total: number) => void;

export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Rub out the lines of tables and forms: the reader takes a framed text for a picture and skips it. */
function unrule(canvas: HTMLCanvasElement): void {
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  const { width, height } = canvas;
  const image = pen.getImageData(0, 0, width, height);
  const { data } = image;
  const dark = new Uint8Array(width * height);
  for (let at = 0; at < dark.length; at++) dark[at] = data[at * 4] * 0.3 + data[at * 4 + 1] * 0.6 + data[at * 4 + 2] * 0.1 < 150 ? 1 : 0;
  const wipe = (at: number) => data.fill(255, at * 4, at * 4 + 4);
  // No letter has a stroke this long.
  const sweep = (lines: number, length: number, step: number, next: number, long: number) => {
    for (let line = 0; line < lines; line++) {
      let run = 0;
      for (let at = 0; at <= length; at++) {
        const place = line * next + at * step;
        if (at < length && dark[place]) {
          run++;
          continue;
        }
        if (run >= long) for (let back = Math.max(-1, at - length); back <= run + 1; back++) if (at - back >= 0) for (const side of [-next, 0, next]) wipe(Math.min(dark.length - 1, Math.max(0, place - back * step + side)));
        run = 0;
      }
    }
  };
  sweep(height, width, 1, width, Math.round(width * 0.12));
  sweep(width, height, width, 1, Math.round(height * 0.04));
  pen.putImageData(image, 0, 0);
}

/** Spanish has the accents that English lacks; reading both at once loses some. */
const TONGUE = LANG === "en" ? "both" : HERE.reader;

let last = 0;
async function openPdf(file: File, password: string | undefined, progress: Progress, stopped: () => boolean): Promise<{ blocks: Block[]; notices: Notice[]; pages: number }> {
  const [{ drawPage, formOf, forget, pageSize, wordsOf }, { fromPages }] = await Promise.all([import("../pdf/view"), import("./pages")]);
  const view = { id: `compare-${++last}`, blob: file, password };
  try {
    const { pages, fields } = await formOf(view);
    const words = await wordsOf(view, pages, (share) => progress("read", Math.round(share * pages), pages));
    const notices = new Set<Notice>();
    const heights: number[] = [];
    const scans = words.flatMap((list, at) => (list.reduce((sum, word) => sum + word.text.length, 0) < 12 ? [at] : []));
    for (const [turn, at] of scans.entries()) {
      if (stopped()) throw new Error("stopped");
      progress("scan", turn + 1, scans.length);
      const [{ readPage }, size] = await Promise.all([import("../scan/read"), pageSize(view, at, 0)]);
      const canvas = await drawPage(view, at, 0, { width: 2200, height: 2200 });
      if (canvas) unrule(canvas);
      const picture = canvas && (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")));
      if (!picture) continue;
      const { words: read } = await readPage(picture, { width: canvas.width, height: canvas.height }, TONGUE, () => undefined);
      if (!read.length) notices.add("blank");
      else {
        notices.add("scanned");
        words[at] = read.filter((word) => /[^|¦_[\]\s–—-]/.test(word.text)).map((word) => ({ text: word.text, x0: word.x * size.width, x1: (word.x + word.width) * size.width, y: (word.y + word.height * 0.8) * size.height, size: word.height * size.height * 0.8 }));
      }
    }
    for (let at = 0; at < pages; at++) heights.push((await pageSize(view, at, 0)).height);
    // Specks and leftovers of lines read as one letter.
    const speck = ({ text, label, page }: Block) => !label && scans.includes((page ?? 0) - 1) && (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 3;
    return { blocks: fromPages(words.map((list, at) => [...list, ...fields[at]]), heights).filter((block) => !speck(block)), notices: [...notices], pages };
  } catch (error) {
    if ((error as Error)?.name === "PasswordException") throw new PaperTrouble(password ? "password" : "locked");
    if ((error as Error)?.name === "InvalidPDFException") throw new PaperTrouble("broken");
    throw error;
  } finally {
    forget(view.id);
  }
}

async function openPhoto(file: File, progress: Progress): Promise<{ blocks: Block[]; notices: Notice[] }> {
  progress("scan", 1, 1);
  const [{ openPhoto: decodePhoto }, { readPage }] = await Promise.all([import("../image/open"), import("../scan/read")]);
  const image = await decodePhoto(file);
  const scale = Math.min(1, 3000 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  unrule(canvas);
  const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!picture) throw new PaperTrouble("broken");
  const { text } = await readPage(picture, { width: canvas.width, height: canvas.height }, TONGUE, () => undefined);
  return { blocks: text.split("\n").filter((line) => line.trim()).map((line) => unlabel(line)), notices: ["scanned"] };
}

/** Read a file on this device. It is told apart by what it holds, not only by its name. */
export async function openPaper(file: File, options: { password?: string; progress: Progress; stopped(): boolean }): Promise<Opened> {
  const { name } = file;
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const start = String.fromCharCode(...head);
  const finish = (kind: Paper["kind"], made: { blocks: Block[]; notices?: Notice[]; pages?: number; source?: WordFile }): Opened => {
    const words = countWords(made.blocks);
    if (!words) throw new PaperTrouble("empty");
    return { name, kind, words, notices: [], source: null, ...made };
  };
  if (start.includes("%PDF-")) return finish("pdf", await openPdf(file, options.password, options.progress, options.stopped));
  if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(name)) return finish("photo", await openPhoto(file, options.progress));
  // Old Word files, and new ones locked with a password.
  if (start.startsWith("\xd0\xcf\x11\xe0") || start.startsWith("{\\rtf")) throw new PaperTrouble("old-word");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (start.startsWith("PK")) {
    const { readOdt, readWord } = await import("./word");
    try {
      return finish("word", start.includes("opendocument.text") ? readOdt(bytes) : readWord(bytes));
    } catch (error) {
      if (error instanceof PaperTrouble) throw error;
      throw new PaperTrouble((error as Error).message === "not-word" ? "kind" : "broken");
    }
  }
  const utf16 = (head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff);
  if (!utf16 && head.includes(0)) throw new PaperTrouble("kind");
  return finish("text", { blocks: fromText(decodeText(bytes)) });
}
