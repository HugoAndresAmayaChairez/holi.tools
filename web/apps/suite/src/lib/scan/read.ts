import type { Worker as Reader } from "tesseract.js";
import { HERE } from "../i18n";
import type { Size } from "./geometry";
import type { Word } from "./pdf";

/** The reader (Tesseract) and its languages are served from this site and load only when someone asks for text. */
export type Tongue = string;
/** Next to English, the other language offered on this page: its own, or Spanish on the English one. */
export const PAIR: Tongue = HERE.id === "en" ? "spa" : HERE.reader;
/** One of the two, or "both". */
export const TONGUES: Tongue[] = [PAIR, "eng", "both"];
export interface Reading {
  text: string;
  words: Word[];
}

let ready: { tongue: Tongue; reader: Promise<Reader> } | null = null;
let tell: (part: number) => void = () => {};

async function start(tongue: Tongue): Promise<Reader> {
  const [{ createWorker }, { default: workerPath }, { default: corePath }] = await Promise.all([
    import("tesseract.js"),
    import("tesseract.js/dist/worker.min.js?url"),
    import("tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url"),
  ]);
  const full = (path: string) => new URL(path, location.href).href;
  return createWorker(tongue === "both" ? [PAIR, "eng"] : tongue, 1, {
    langPath: full("/ocr"),
    workerPath: full(workerPath),
    corePath: full(corePath),
    workerBlobURL: false,
    cacheMethod: "none",
    logger: ({ status, progress }) => {
      if (status === "recognizing text") tell(progress);
    },
  });
}

/** `loose` also keeps the words it is not sure about, as emails and codes often are. */
export async function readPage(picture: Blob, size: Size, tongue: Tongue, progress: (part: number) => void, loose = false): Promise<Reading> {
  if (ready?.tongue !== tongue) {
    void ready?.reader.then((old) => old.terminate()).catch(() => {});
    const reader = start(tongue);
    ready = { tongue, reader };
    reader.catch(() => {
      if (ready?.reader === reader) ready = null;
    });
  }
  const reader = await ready.reader;
  tell = progress;
  const { data } = await reader.recognize(picture, {}, { text: true, blocks: true });
  const words = (data.blocks ?? [])
    .flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines))
    .flatMap((line) =>
      line.words
        .filter((word) => (word.confidence > 20 || (loose && /[\p{L}\d]{3}/u.test(word.text))) && word.text.trim())
        .map(({ text, bbox }) => ({
          text,
          x: bbox.x0 / size.width,
          width: (bbox.x1 - bbox.x0) / size.width,
          // The height of the line, so that a selection looks even.
          y: line.bbox.y0 / size.height,
          height: (line.bbox.y1 - line.bbox.y0) / size.height,
          own: { y: bbox.y0 / size.height, height: (bbox.y1 - bbox.y0) / size.height },
        })),
    );
  const paragraphs = (data.blocks ?? []).flatMap((block) => block.paragraphs.map(({ lines }) => flow(lines)));
  return { text: tidy(paragraphs.join("\n\n")), words };
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Row {
  text: string;
  bbox: Box;
  words: { text: string; bbox: Box }[];
}
/**
 * Undo the line breaks that only exist because the paper ended. A line keeps its
 * break when the next word would have fitted, or when wide gaps make it a table.
 */
export function flow(rows: Row[]): string {
  const right = Math.max(...rows.map((row) => row.bbox.x1));
  let text = "";
  rows.forEach((row, at) => {
    const now = row.text.trim();
    const next = rows[at + 1];
    text += now;
    if (!next) return;
    const tall = row.bbox.y1 - row.bbox.y0;
    const table = [row, next].some(({ words }) => words.some((word, index) => index > 0 && word.bbox.x0 - words[index - 1].bbox.x1 > tall * 1.6));
    const first = next.words[0]?.bbox;
    const full = !!first && row.words.length > 3 && row.bbox.x1 + (first.x1 - first.x0) + tall * 0.2 > right;
    if (table || !full) text += "\n";
    else if (/\p{Ll}-$/u.test(now) && /^\p{Ll}/u.test(next.text)) text = text.slice(0, -1);
    else text += " ";
  });
  return text;
}

/** Join what the reader leaves loose: spaces at the ends and runs of empty lines. */
export const tidy = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
