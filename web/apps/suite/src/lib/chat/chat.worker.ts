import { LANG, LOCALE, t } from "../i18n";
import type { Text } from "../i18n";
import { openPhoto } from "../image/open";
import { isPicture, layout, type Page, type Setup } from "./layout";
import { files, paint, THEMES, type Pen, type Scene } from "./paint";
import { guessMe, parseChat, titleOf, type Chat, type Kind, type Message, type Order } from "./parse";
import { Pdf, type Pixels } from "./pdf";
import { readPhoto, voiceLength, type Photo } from "./photo";
import { BOLD, ITALIC, readFace, Typesetter, type Face } from "./type";
import { loose, openZip, type Entry } from "./zip";

export type Quality = "light" | "good" | "full";
export interface Options {
  me: string;
  /** First and last moment, both included. */
  from: number;
  to: number;
  pictures: boolean;
  notices: boolean;
  paper: "letter" | "a4";
  size: number;
  theme: string;
}
export interface Summary {
  title: string;
  group: boolean;
  me: string;
  people: Chat["people"];
  first: number;
  last: number;
  total: number;
  counts: Partial<Record<Kind, number>>;
  missing: number;
  order: Order;
  unsure: boolean;
}
export interface Plan {
  pages: number;
  width: number;
  height: number;
  messages: number;
  pictures: number;
}
export type Ask =
  | { kind: "open"; files: File[] }
  | { kind: "order"; order: Order }
  | { kind: "plan"; options: Options }
  | { kind: "page"; number: number; width: number }
  | { kind: "build"; quality: Quality }
  | { kind: "stop" };
export interface Answers {
  open: Summary;
  order: Summary;
  plan: Plan;
  page: ImageBitmap | null;
  build: Blob | null;
  stop: null;
}
/** A still of a video. Only the page can open videos, so it takes these for us. */
export interface Still {
  image: ImageBitmap;
  seconds: number;
}

const FAMILY = '"Holi Chat", system-ui, -apple-system, "Segoe UI", "Noto Sans", sans-serif';
const PICTURES = '"Holi Flags", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif';
const canvasFont = (size: number, style: number) => `${style & ITALIC ? "italic " : ""}${style & BOLD ? 700 : 400} ${size}px ${FAMILY}`;
const fonts = (globalThis as unknown as { fonts?: FontFaceSet }).fonts;

/* ---------- fonts ---------- */
let type: Typesetter;
let faces: [Face, Face];
const pad = new OffscreenCanvas(1, 1).getContext("2d")!;
const sizes = new Map<string, number>();
function measure(text: string, style: number): number {
  const key = `${style & 3}${text}`;
  let width = sizes.get(key);
  if (width === undefined) {
    pad.font = canvasFont(100, style);
    width = pad.measureText(text).width / 100;
    if (sizes.size > 200_000) sizes.clear();
    sizes.set(key, width);
  }
  return width;
}
async function loadFonts(): Promise<void> {
  if (type) return;
  const read = async (weight: number) => {
    const answer = await fetch(`/fonts/onest-${weight}.ttf`);
    if (!answer.ok) throw new Error("Font");
    const bytes = await answer.arrayBuffer();
    fonts?.add(await new FontFace("Holi Chat", bytes, { weight: String(weight) }).load());
    return readFace(new Uint8Array(bytes));
  };
  faces = await Promise.all([read(400), read(700)]);
  type = new Typesetter(faces, measure);
}
/** Windows has no pictures for flags and would write two letters. */
async function loadFlags(text: string): Promise<void> {
  if (!fonts || !/Windows/.test(navigator.userAgent) || !/\p{Regional_Indicator}|\u{1f3f4}\u{e0067}/u.test(text)) return;
  try {
    const { default: url } = await import("country-flag-emoji-polyfill/dist/TwemojiCountryFlags.woff2?url");
    const face = new FontFace("Holi Flags", `url(${new URL(url, location.href).href})`, { unicodeRange: "U+1F1E6-1F1FF, U+1F3F4, U+E0062-E007F" });
    fonts.add(await face.load());
  } catch (error) {
    console.warn("Flags", error);
  }
}

/* ---------- the chat ---------- */
/** All we know of one export. Each chat has its own, so nothing of one can show up in another. */
class Archive {
  shapes = new Map<string, Photo>();
  details = new Map<string, string>();
  stills = new Map<string, Blob>();
  learning = new Map<string, Promise<void>>();
  /** Pictures already opened for the preview. */
  recent = new Map<string, ImageBitmap>();
  constructor(public entries: Map<string, Entry>, public text: string, public source: string, public chat: Chat) {}
}
let archive: Archive;
/** Changes when a PDF starts, stops or is left behind. */
let building = 0;

async function open(list: File[]): Promise<Summary> {
  await loadFonts();
  const zips: File[] = [];
  const others: File[] = [];
  for (const file of list) {
    const magic = new DataView(await file.slice(0, 4).arrayBuffer());
    const isZip = magic.byteLength === 4 && magic.getUint32(0) === 0x504b0304 && /\.zip$|^[^.]*$/i.test(file.name);
    (isZip ? zips : others).push(file);
  }
  const isChat = (name: string) => /^_chat.*\.txt$|whatsapp.*\.txt$/i.test(name);
  // Two chats in one PDF would mix the messages of different people.
  if (zips.length > 1 || (!zips.length && others.filter(({ name }) => isChat(name)).length > 1)) throw new Error("many-chats");
  const all = zips.length ? await openZip(zips[0]) : others.map(loose);
  const zip = zips[0]?.name ?? "";
  const names = new Map(all.map((entry) => [entry.name, entry]));
  // A chat may carry other text files, even other exports: the one named like the ZIP is the good one.
  const rank = ({ name }: Entry) => (/^_chat\.txt$/i.test(name) || (zip && titleOf(name) && titleOf(name) === titleOf(zip)) ? 2 : isChat(name) ? 1 : 0);
  const texts = all.filter(({ name }) => /\.txt$/i.test(name)).sort((a, b) => rank(b) - rank(a) || b.size - a.size);
  for (const entry of texts) {
    const words = new TextDecoder().decode(await entry.bytes());
    const from = /^_chat\.txt$/i.test(entry.name) ? zip : entry.name;
    const found = parseChat(words, from, new Set(names.keys()));
    if (!found) continue;
    const next = new Archive(names, words, from, found);
    await Promise.all([loadFlags(words), readShapes(next)]);
    archive?.recent.forEach((image) => image.close());
    archive?.recent.clear();
    archive = next;
    book = null;
    building++;
    return summary();
  }
  throw new Error(texts.length ? "no-messages" : "no-text");
}

async function readShapes({ chat, entries, shapes }: Archive): Promise<void> {
  const waiting = [...new Set(chat.messages.filter((message) => isPicture(message) && message.kind !== "video").map(({ file }) => file!))];
  const one = async () => {
    for (let name = waiting.pop(); name; name = waiting.pop()) {
      const entry = entries.get(name)!;
      try {
        let photo = readPhoto(await entry.head(65_536)) ?? readPhoto(await entry.head(1_000_000));
        if (!photo) {
          const image = await openPhoto(new Blob([(await entry.bytes()) as BlobPart]));
          photo = { width: image.width, height: image.height, jpeg: 0 };
          image.close();
        }
        if (photo.width && photo.height) shapes.set(name, photo);
      } catch (error) {
        console.warn("Unreadable picture", error);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, one));
  // What cannot be opened is listed as a file instead of leaving a hole.
  for (const message of chat.messages) if (isPicture(message) && message.kind !== "video" && !shapes.has(message.file!)) message.kind = "doc";
}

function summary(): Summary {
  const { chat } = archive;
  const { title, group, people, messages, order, unsure } = chat;
  const counts: Summary["counts"] = {};
  let first = Infinity;
  let last = -Infinity;
  let total = 0;
  for (const { kind, at, who } of messages) {
    if (who) total++;
    counts[kind] = (counts[kind] ?? 0) + 1;
    first = Math.min(first, at);
    last = Math.max(last, at);
  }
  return { title, group, me: guessMe(chat), people, first, last, total, counts, missing: messages.filter((message) => message.missing).length, order, unsure };
}

/* ---------- pages ---------- */
interface Book {
  archive: Archive;
  pages: Page[];
  scene: Scene;
  name: string;
  months: Map<number, string>;
}
/** The pages of the chat that is open; nothing while they are being laid out. */
let book: Book | null = null;
const NAMES: Record<Exclude<Kind, "text">, [here: Text, missing: Text]> = {
  photo: ["Foto", "Foto no incluida"],
  sticker: ["Sticker", "Sticker no incluido"],
  video: ["Video", "Video no incluido"],
  voice: ["Nota de voz", "Nota de voz no incluida"],
  audio: ["Audio", "Audio no incluido"],
  contact: ["Contacto", "Contacto no incluido"],
  doc: ["Archivo", "Archivo no incluido"],
};
function label(message: Message): string {
  if (message.deleted) return t("Mensaje eliminado");
  if (message.kind === "text") return "";
  if (message.missing) return t(NAMES[message.kind][1]);
  return message.kind === "doc" ? message.file!.replace(/^\d{8}-/, "") : t(NAMES[message.kind][0]);
}

function plan(options: Options): Plan {
  book = null;
  const { chat, shapes, details } = archive;
  const dates = new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const short = new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  const monthly = new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", month: "long", year: "numeric" });
  const number = new Intl.NumberFormat(LOCALE);
  const days = new Map<number, string>();
  const day = (at: number) => {
    const key = Math.floor(at / 86_400_000);
    if (!days.has(key)) days.set(key, dates.format(at));
    return days.get(key)!;
  };
  const time = (at: number) => {
    const minutes = Math.floor(at / 60_000) % 1440;
    const hour = Math.floor(minutes / 60);
    const rest = String(minutes % 60).padStart(2, "0");
    if (!chat.half) return `${String(hour).padStart(2, "0")}:${rest}`;
    return `${hour % 12 || 12}:${rest} ${LANG === "en" ? (hour < 12 ? "AM" : "PM") : hour < 12 ? "a. m." : "p. m."}`;
  };
  const messages = chat.messages
    .filter(({ at, who }) => at >= options.from && at <= options.to && (who || options.notices))
    .map((message) => (options.pictures || !isPicture(message) ? message : { ...message, missing: true }));
  const counts = new Map<string, number>();
  let written = 0;
  for (const { who } of messages) {
    if (!who) continue;
    written++;
    counts.set(who, (counts.get(who) ?? 0) + 1);
  }
  const people = [...counts].sort((a, b) => b[1] - a[1]);
  const shown = people.slice(0, 12).map(([name, sum]) => `${name}: ${number.format(sum)}`);
  if (people.length > 12) shown.push(t("y {0} más", people.length - 12));
  const name = chat.title ? (chat.group ? chat.title : t("Chat con {0}", chat.title)) : chat.group || chat.people.length !== 2 ? t("Chat de grupo") : t("{0} y {1}", chat.people[0].name, chat.people[1].name);
  const range = messages.length ? [short.format(messages[0].at), short.format(messages.at(-1)!.at)] : [];
  const totals = [written === 1 ? t("{0} mensaje", 1) : t("{0} mensajes", number.format(written)), range[0] === range[1] ? range[0] : range.join(" – ")].filter(Boolean).join(" · ");
  const paper = options.paper === "a4" ? { width: 595.28, height: 841.89 } : { width: 612, height: 792 };
  const setup: Setup = {
    paper,
    size: options.size,
    me: options.me,
    names: chat.group || chat.people.length > 2 || !options.me,
    shape: (file) => shapes.get(file),
    day,
    time,
    label,
    edited: t("Editado"),
    broken: t("No se pudo abrir"),
    words: { title: name, totals, people: shown.join("   ") },
  };
  const pages = layout(messages, type, setup);
  const months = new Map<number, string>();
  let month = "";
  pages.forEach((page, at) =>
    page.parts.forEach(({ block }) => {
      const now = block.kind === "day" ? monthly.format(messages[block.at].at) : month;
      if (now === month) return;
      month = now;
      if (!months.has(at)) months.set(at, now[0].toUpperCase() + now.slice(1));
    }),
  );
  book = {
    archive,
    pages,
    name,
    months,
    scene: { messages, setup, theme: THEMES[options.theme] ?? THEMES.green, people: new Map(chat.people.map((one, at) => [one.name, at])), detail: (file) => details.get(file) ?? "" },
  };
  return { pages: pages.length, ...paper, messages: messages.length, pictures: messages.filter(isPicture).length };
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;
const waiting = new Map<number, (still: Still | null) => void>();
let stillId = 0;
async function takeStill({ entries, details, stills }: Archive, name: string): Promise<void> {
  const bytes = await entries.get(name)!.bytes();
  const id = ++stillId;
  const still = await new Promise<Still | null>((resolve) => {
    waiting.set(id, resolve);
    postMessage({ still: id, video: new Blob([bytes as BlobPart], { type: /\.mov$/i.test(name) ? "video/quicktime" : /\.webm$/i.test(name) ? "video/webm" : "video/mp4" }) });
  });
  if (!still) return;
  if (still.seconds) details.set(name, clock(still.seconds));
  stills.set(name, await jpeg(still.image, still.image.width, still.image.height, 0.8));
  still.image.close();
}
async function study(from: Archive, name: string, kind: Kind): Promise<void> {
  const { entries, details } = from;
  const entry = entries.get(name);
  if (!entry) return;
  try {
    if (kind === "video") await takeStill(from, name);
    else if (kind === "voice" || (kind === "audio" && /\.ogg$/i.test(name))) {
      const seconds = voiceLength(await entry.bytes());
      if (seconds) details.set(name, clock(seconds));
    } else if (kind === "contact") {
      const card = new TextDecoder().decode(await entry.bytes());
      details.set(name, /^FN[^:\r\n]*:(.+)$/m.exec(card)?.[1].trim() ?? "");
    } else if (kind === "doc") {
      const { size } = entry;
      details.set(name, size < 1_000_000 ? `${Math.max(1, Math.round(size / 1000))} KB` : `${(size / 1_000_000).toFixed(1)} MB`);
    }
  } catch (error) {
    console.warn("Unreadable file", error);
  }
}
/** Learn what a page shows about its files before drawing it. */
async function learn(from: Archive, page: Page, messages: Message[]): Promise<void> {
  await Promise.all(
    files(page, messages).map(({ file, kind }) => {
      const name = file!;
      if (!from.learning.has(name)) from.learning.set(name, study(from, name, kind));
      return from.learning.get(name);
    }),
  );
}

async function jpeg(image: ImageBitmap, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, width, height);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(image, 0, 0, width, height);
  return canvas.convertToBlob({ type: "image/jpeg", quality });
}

/* ---------- preview ---------- */
async function picture({ entries, shapes, stills, recent }: Archive, name: string): Promise<ImageBitmap | null> {
  const kept = recent.get(name);
  if (kept) {
    recent.delete(name);
    recent.set(name, kept);
    return kept;
  }
  const blob = stills.get(name) ?? (shapes.has(name) ? new Blob([(await entries.get(name)!.bytes()) as BlobPart]) : null);
  if (!blob) return null;
  try {
    const whole = await openPhoto(blob);
    const scale = Math.min(1, 800 / Math.max(whole.width, whole.height));
    const image = await createImageBitmap(whole, { resizeWidth: Math.max(1, Math.round(whole.width * scale)), resizeHeight: Math.max(1, Math.round(whole.height * scale)), resizeQuality: "medium" });
    whole.close();
    recent.set(name, image);
    return image;
  } catch {
    return null;
  }
}
function trim({ recent }: Archive) {
  for (const [name, image] of recent) {
    if (recent.size <= 80) return;
    image.close();
    recent.delete(name);
  }
}

function canvasPen(pen: OffscreenCanvasRenderingContext2D, pictures: Map<string, ImageBitmap | null>): Pen {
  const write = (x: number, y: number, words: string, size: number, style: number, color: string, width?: number) => {
    pen.font = canvasFont(size, style);
    pen.fillStyle = color;
    pen.fillText(words, x, y, width);
  };
  return {
    box(x, y, width, height, radius, fill, edge) {
      pen.beginPath();
      pen.roundRect(x, y, width, height, Math.min(radius, width / 2, height / 2));
      pen.fillStyle = fill;
      pen.fill();
      if (!edge) return;
      pen.strokeStyle = edge;
      pen.lineWidth = 0.6;
      pen.stroke();
    },
    shape(points, fill) {
      pen.beginPath();
      points.forEach(([x, y]) => pen.lineTo(x, y));
      pen.fillStyle = fill;
      pen.fill();
    },
    text(x, y, words, size, style, color) {
      pen.fontKerning = "none";
      write(x, y, words, size, style, color);
      pen.fontKerning = "auto";
    },
    drawn(x, y, width, words, size, style, color) {
      write(x, y, words, size, style, color, width + 0.5);
    },
    emoji(x, y, words, size) {
      pen.font = `${size}px ${PICTURES}`;
      pen.textAlign = "center";
      pen.fillStyle = "#17151f";
      pen.fillText(words, x + size * 0.625, y, size * 1.25);
      pen.textAlign = "left";
    },
    picture(file, x, y, width, height, radius) {
      const image = pictures.get(file);
      if (!image) return false;
      pen.save();
      pen.beginPath();
      pen.roundRect(x, y, width, height, radius);
      pen.clip();
      pen.drawImage(image, x, y, width, height);
      pen.restore();
      return true;
    },
    link() {},
  };
}

async function preview(number: number, width: number): Promise<ImageBitmap | null> {
  if (!book) return null;
  const { archive: from, pages, scene } = book;
  const page = pages[number - 1];
  if (!page) return null;
  await learn(from, page, scene.messages);
  const names = files(page, scene.messages);
  const pictures = new Map<string, ImageBitmap | null>();
  for (const { file } of names) pictures.set(file!, await picture(from, file!));
  const { paper } = scene.setup;
  const scale = width / paper.width;
  const canvas = new OffscreenCanvas(Math.round(width), Math.round(paper.height * scale));
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.scale(scale, scale);
  paint(page, number, pages.length, scene, type, canvasPen(pen, pictures));
  trim(from);
  return canvas.transferToImageBitmap();
}

/* ---------- PDF ---------- */
/** Emojis, and letters our font does not have, as the browser draws them. */
function stamp(words: string, size: number, style: number, width: number) {
  if (!size) {
    const pen = new OffscreenCanvas(100, 100).getContext("2d", { willReadFrequently: true })!;
    pen.font = `80px ${PICTURES}`;
    pen.textAlign = "center";
    pen.fillStyle = "#17151f";
    pen.fillText(words, 50, 78, 100);
    return { pixels: pen.getImageData(0, 0, 100, 100), color: true, rise: 0 };
  }
  // Three dots per point: about 216 per inch.
  const scale = 3;
  const wide = Math.max(1, Math.ceil((width + size * 0.4) * scale));
  const tall = Math.ceil(size * 1.7 * scale);
  const pen = new OffscreenCanvas(wide, tall).getContext("2d", { willReadFrequently: true })!;
  pen.scale(scale, scale);
  pen.font = canvasFont(size, style);
  pen.fillStyle = "#17151f";
  pen.fillText(words, size * 0.2, size * 1.2, width + 0.5);
  return { pixels: pen.getImageData(0, 0, wide, tall), color: /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(words), rise: size * 1.2 };
}

const DENSITY: Record<Exclude<Quality, "full">, { dots: number; quality: number }> = { light: { dots: 150, quality: 0.6 }, good: { dots: 300, quality: 0.8 } };
async function pixels({ entries, shapes, stills }: Archive, name: string, width: number, quality: Quality): Promise<Pixels | null> {
  const still = stills.get(name);
  const photo = shapes.get(name);
  if (still) {
    const image = await createImageBitmap(still);
    const { width, height } = image;
    image.close();
    return { jpeg: new Uint8Array(await still.arrayBuffer()), width, height };
  }
  if (!photo) return null;
  const bytes = await entries.get(name)!.bytes();
  const target = quality === "full" ? Infinity : Math.round((width / 72) * DENSITY[quality].dots);
  // A photo that is already small enough goes in untouched, once we know that it opens.
  if (photo.jpeg && (quality === "full" || (quality === "good" && photo.width <= target * 1.3))) {
    (await createImageBitmap(new Blob([bytes as BlobPart]), { resizeWidth: 16, resizeHeight: 16 })).close();
    return { jpeg: bytes, width: photo.width, height: photo.height, gray: photo.jpeg === 1 };
  }
  const image = await openPhoto(new Blob([bytes as BlobPart]));
  try {
    const scale = Math.min(1, target / image.width);
    const wide = Math.max(1, Math.round(image.width * scale));
    const tall = Math.max(1, Math.round(image.height * scale));
    if (/\.(webp|png|gif)$/i.test(name)) {
      const pen = new OffscreenCanvas(wide, tall).getContext("2d", { willReadFrequently: true })!;
      pen.imageSmoothingQuality = "high";
      pen.drawImage(image, 0, 0, wide, tall);
      const { data } = pen.getImageData(0, 0, wide, tall);
      for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return { rgba: data, width: wide, height: tall };
    }
    const blob = await jpeg(image, wide, tall, quality === "full" ? 0.92 : DENSITY[quality].quality);
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: wide, height: tall };
  } finally {
    image.close();
  }
}

async function build(quality: Quality): Promise<Blob | null> {
  if (!book) return null;
  const mine = ++building;
  const { archive: from, pages, scene, name, months } = book;
  const pdf = new Pdf(faces, stamp);
  let told = 0;
  for (const [at, page] of pages.entries()) {
    await learn(from, page, scene.messages);
    // The same sticker sent a hundred times is stored once.
    const marks = new Map<string, string>();
    for (const { block, from: line } of page.parts) {
      if (line) continue;
      for (const media of block.media) {
        const file = scene.messages[media.at].file!;
        const mark = `${from.entries.get(file)?.mark} ${Math.round(media.width)}`;
        marks.set(file, mark);
        if (pdf.has(mark)) continue;
        try {
          const found = await pixels(from, file, media.width, quality);
          if (found) pdf.image(mark, found);
        } catch (error) {
          console.warn("Unreadable picture", error);
        }
      }
    }
    if (mine !== building) return null;
    const month = months.get(at);
    if (month) pdf.mark(month);
    pdf.page(scene.setup.paper.width, scene.setup.paper.height, (pen) =>
      paint(page, at + 1, pages.length, scene, type, { ...pen, picture: (file, ...rest) => pen.picture(marks.get(file) ?? "", ...rest) }),
    );
    const now = Date.now();
    if (now - told > 80) {
      told = now;
      postMessage({ progress: (at + 1) / pages.length });
      // Lets a stop or a page of the preview through.
      await new Promise((resolve) => setTimeout(resolve));
      if (mine !== building) return null;
    }
  }
  return pdf.finish(name, LANG);
}

async function answer(ask: Ask): Promise<unknown> {
  switch (ask.kind) {
    case "open":
      return open(ask.files);
    case "order": {
      const { text, source, entries, shapes, chat } = archive;
      const next = parseChat(text, source, new Set(entries.keys()), ask.order);
      if (next) {
        book = null;
        next.unsure = chat.unsure;
        archive.chat = next;
        for (const message of next.messages) if (isPicture(message) && message.kind !== "video" && !shapes.has(message.file!)) message.kind = "doc";
      }
      return summary();
    }
    case "plan":
      return plan(ask.options);
    case "page":
      return preview(ask.number, ask.width);
    case "build":
      return build(ask.quality);
    case "stop":
      building++;
      return null;
  }
}

addEventListener("message", async ({ data }: MessageEvent<{ id: number; ask: Ask } | { still: number; found: Still | null }>) => {
  if ("still" in data) {
    waiting.get(data.still)?.(data.found);
    waiting.delete(data.still);
    return;
  }
  try {
    const found = await answer(data.ask);
    postMessage({ id: data.id, answer: found }, { transfer: found instanceof ImageBitmap ? [found] : [] });
  } catch (error) {
    console.error(error);
    postMessage({ id: data.id, failed: error instanceof Error ? error.message : "failed" });
  }
});
