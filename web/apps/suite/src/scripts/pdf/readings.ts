import { COVER, type Reading } from "../../lib/pdf/ink";
import { turnRect, type Item, type Rect } from "../../lib/pdf/plan";
import { garbled, looksScanned, type PageText } from "../../lib/pdf/text";
import type { Grey } from "../../lib/pdf/snug";
import { lettersOf, textOf } from "../../lib/pdf/inside";
import { drawPage, pageSize } from "../../lib/pdf/view";
import { docs, viewOf } from "./state";

/** What each page says: the text it brings and what was read in it as a picture. */
export const coversOf = (item: Item) => item.marks.filter((mark) => mark.art === COVER);
const place = (item: Item): string => {
  const doc = docs.get(item.source);
  return doc ? `${viewOf(doc).id} ${item.page}` : "";
};
/** A page and what is covered in it: something read before covering it must never come back. */
export const pageKey = (item: Item): string =>
  `${place(item)} ${coversOf(item).map((mark) => Object.values(turnRect(mark, -mark.turn)).map((side) => side.toFixed(4)).join()).sort().join(" ")}`;

const readings = new Map<string, Reading>();
export const readingOf = (item: Item): Reading | undefined => readings.get(pageKey(item));
export const keepReading = (key: string, reading: Reading): unknown => readings.set(key, reading);

/** Words read before some of them were covered: only to look for more, never for a file. */
export const readBefore = (item: Item): Reading | undefined => readingOf(item) ?? [...readings].find(([key]) => key.startsWith(`${place(item)} `))?.[1];
/** Without words of its own, whatever is covered. */
export const wordless = (item: Item): boolean => {
  const text = texts.get(place(item));
  return !!text && looksScanned(text);
};

/** Its own text is of no use, so what was read in its picture takes its place. */
export const isGarbled = (item: Item): boolean => {
  const text = texts.get(place(item));
  return !!text && garbled(text);
};

const texts = new Map<string, PageText>();
/** The text inside the file, as it is shown before any turn made here. */
export async function pageText(item: Item): Promise<PageText> {
  const key = place(item);
  const known = texts.get(key);
  if (known) return known;
  // A page that cannot be read as text can still be read as a picture.
  const text = await textOf(viewOf(docs.get(item.source)!), item.page).catch((error): PageText => {
    console.warn(error);
    return { size: { width: 1, height: 1 }, pieces: [] };
  });
  texts.set(key, text);
  return text;
}
const exact = new Map<string, PageText>();
/** The same with the place of each letter and what is written in its form: what is covered has to be covered whole. */
export async function pageLetters(item: Item): Promise<PageText> {
  const key = place(item);
  const known = exact.get(key);
  if (known) return known;
  const text = await pageText(item);
  const { letters, fields } = await lettersOf(viewOf(docs.get(item.source)!), item.page);
  const full = { size: text.size, pieces: [...text.pieces, ...fields], letters };
  exact.set(key, full);
  return full;
}
/** Undefined while nobody has looked. A page with covers becomes a picture. */
export function isScan(item: Item): boolean | undefined {
  if (coversOf(item).length) return true;
  const text = texts.get(place(item));
  return text && looksScanned(text);
}
/** Still to be read, or turned since. */
export const unread = (item: Item): boolean => isScan(item) === true && readingOf(item)?.turn !== item.turn;

/** Forget the files that are gone. */
export function sweepReadings(): void {
  const alive = new Set([...docs.values()].map((doc) => viewOf(doc).id));
  for (const map of [readings, texts, exact]) for (const key of map.keys()) if (!alive.has(key.slice(0, key.indexOf(" ")))) map.delete(key);
}

/** The page as a picture, with what is covered painted over. Nothing of what was beneath is left in it. */
export async function shoot(item: Item, dpi: number, turn: number): Promise<{ canvas: HTMLCanvasElement; size: { width: number; height: number } }> {
  const file = viewOf(docs.get(item.source)!);
  const size = await pageSize(file, item.page, turn);
  const canvas = (await drawPage(file, item.page, turn, { width: (size.width * dpi) / 72, height: (size.height * dpi) / 72 }))!;
  const pen = canvas.getContext("2d")!;
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.globalAlpha = 1;
  pen.globalCompositeOperation = "source-over";
  pen.fillStyle = "#000";
  for (const mark of coversOf(item)) {
    const { x, y, width, height }: Rect = turnRect(mark, turn - mark.turn);
    const [left, top] = [Math.floor(x * canvas.width), Math.floor(y * canvas.height)];
    pen.fillRect(left, top, Math.ceil((x + width) * canvas.width) - left, Math.ceil((y + height) * canvas.height) - top);
  }
  return { canvas, size };
}
/** The page as it is, in shades of grey, to find where the ink of each word ends. */
export async function greyOf(item: Item, turn: number): Promise<Grey> {
  const file = viewOf(docs.get(item.source)!);
  const size = await pageSize(file, item.page, turn);
  const canvas = (await drawPage(file, item.page, turn, { width: (size.width * 200) / 72, height: (size.height * 200) / 72 }))!;
  const { width, height } = canvas;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0;
  const data = new Uint8Array(width * height);
  for (let at = 0; at < data.length; at++) data[at] = (pixels[at * 4] * 77 + pixels[at * 4 + 1] * 151 + pixels[at * 4 + 2] * 28) >> 8;
  return { width, height, data };
}
export const blobOf = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) => canvas.toBlob((blob) => {
    // Phones run out of memory for canvases long before the browser frees them.
    canvas.width = canvas.height = 0;
    if (blob) resolve(blob);
    else reject(new Error("canvas"));
  }, type, quality));
