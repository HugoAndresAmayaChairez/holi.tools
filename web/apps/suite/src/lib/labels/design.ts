/** What one label looks like. Places and sizes in millimetres, letters in points. */
import { plain } from "../tools";
import { columnsOf, type Role, type Table } from "./table";

interface Base {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface TextItem extends Base {
  kind: "text";
  /** With marks such as {Nombre}, or {#} for the number of the label. */
  text: string;
  /** The largest it may be: a long name goes down from here until it fits. */
  size: number;
  bold: boolean;
  display: boolean;
  upper: boolean;
  align: "left" | "center" | "right";
  valign: "top" | "middle" | "bottom";
  color: string;
}
export interface CodeItem extends Base {
  kind: "qr" | "bars";
  text: string;
  color: string;
}
export interface PhotoItem extends Base {
  kind: "photo";
  /** The column that says which photo goes here. */
  text: string;
  round: number;
}
export interface ImageItem extends Base {
  kind: "image";
  /** Data URL. */
  src: string;
  fit: "contain" | "cover";
}
export interface BoxItem extends Base {
  kind: "box";
  color: string;
  round: number;
}
export type Item = TextItem | CodeItem | PhotoItem | ImageItem | BoxItem;
export type Kind = Item["kind"];
export interface Design {
  w: number;
  h: number;
  back: string;
  items: Item[];
}
export const INK = "#17151f";
/** A new name for an item, without repeating one of this design. */
export function newId(items: Item[]): string {
  let at = items.length + 1;
  while (items.some((item) => item.id === `i${at}`)) at++;
  return `i${at}`;
}

/* ---------- words ---------- */
const MARK = /\{([^{}]+)\}/g;
/**
 * The words of one row. A line whose marks are all empty disappears, so an
 * address without a second line leaves no gap.
 */
export function fillText(text: string, table: Table, row: number, first = 1): string {
  const cells = table.rows[row];
  const at = new Map(table.head.map((title, index) => [plain(title), index]));
  return text
    .split("\n")
    .flatMap((line) => {
      let marks = 0;
      let full = 0;
      const done = line.replace(MARK, (_, name: string) => {
        marks++;
        const value = /^#+$/.test(name) ? String(first + row).padStart(name.length, "0") : (cells?.[at.get(plain(name)) ?? -1] ?? "");
        if (value) full++;
        return value;
      });
      if (marks && !full) return [];
      // Tidy what an empty mark leaves behind: "Puebla, " or " · Ventas".
      return [marks > full ? done.replace(/\s{2,}/g, " ").replace(/^[\s,;·|/-]+|[\s,;·|/-]+$/g, "") : done];
    })
    .join("\n")
    .trim();
}
export const marksOf = (text: string): string[] => [...text.matchAll(MARK)].map(([, name]) => name);
export const usesNumber = (design: Design): boolean => design.items.some((item) => "text" in item && marksOf(item.text).some((name) => /^#+$/.test(name)));
/** Marks that no column answers to. */
export function lost(design: Design, head: string[]): string[] {
  const known = new Set(head.map(plain));
  return [...new Set(design.items.flatMap((item) => ("text" in item ? marksOf(item.text) : [])))].filter((name) => !/^#+$/.test(name) && !known.has(plain(name)));
}
export function rename(design: Design, from: string, to: string): Design {
  const swap = (text: string) => text.replace(MARK, (whole, name: string) => (plain(name) === plain(from) ? `{${to}}` : whole));
  return { ...design, items: design.items.map((item) => ("text" in item ? { ...item, text: swap(item.text) } : item)) };
}
/** Point a design at another list: each mark goes to the column that plays the same part. */
export function follow(design: Design, before: string[], after: string[]): Design {
  const [old, now] = [columnsOf(before), columnsOf(after)];
  return lost(design, after).reduce((made, name) => {
    const role = (Object.keys(old) as Role[]).find((key) => plain(before[old[key]!] ?? "") === plain(name));
    const at = role && now[role];
    return at === undefined ? made : rename(made, name, after[at]);
  }, design);
}

/* ---------- size ---------- */
const round = (value: number) => Math.round(value * 100) / 100;
export function resize(design: Design, w: number, h: number): Design {
  const [kx, ky] = [w / design.w, h / design.h];
  const k = Math.min(kx, ky);
  return {
    ...design, w, h,
    items: design.items.map((item) => {
      const box = { x: round(item.x * kx), y: round(item.y * ky), w: round(item.w * kx), h: round(item.h * ky) };
      if (item.kind === "text") return { ...item, ...box, size: Math.max(4, round(item.size * k)) };
      if (item.kind === "box" || item.kind === "bars") return { ...item, ...box };
      // Codes and pictures keep their proportion, centred where they were.
      const [wide, tall] = [item.w * k, item.h * k];
      return { ...item, x: round(box.x + (box.w - wide) / 2), y: round(box.y + (box.h - tall) / 2), w: round(wide), h: round(tall) };
    }),
  };
}

/* ---------- templates ---------- */
export type TemplateId = "band" | "clean" | "color" | "photo" | "plain" | "side" | "price" | "centre";
export const BADGES: TemplateId[] = ["band", "clean", "color", "photo"];
export const LABELS: TemplateId[] = ["plain", "side", "price", "centre"];

const words = (item: Partial<TextItem> & Pick<TextItem, "text" | "x" | "y" | "w" | "h" | "size">): Omit<TextItem, "id"> => ({
  kind: "text", bold: false, display: false, upper: false, align: "center", valign: "middle", color: INK, ...item,
});
/** Black or white, whichever reads better on that colour. */
export function over(color: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(color.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.25 ? INK : "#ffffff";
}

export interface Say {
  /** Name of the event printed on a badge until the person writes theirs. */
  event: string;
}
/** A design for that size and that list. */
export function template(id: TemplateId, w: number, h: number, head: string[], color: string, say: Say): Design {
  const found = columnsOf(head);
  const mark = (role: Role) => (found[role] === undefined ? "" : `{${head[found[role]!]}}`);
  const name = mark("name");
  const used = new Set([found.name, found.code, found.photo, found.price, found.copies]);
  const rest = head.filter((_, at) => !used.has(at)).map((title) => `{${title}}`);
  const code = mark("code");
  const tall = h > w * 1.05;
  const short = Math.min(w, h);
  const pad = Math.max(1.5, short * 0.07);
  const items: Omit<Item, "id">[] = [];
  let back = "#ffffff";
  const put = (...more: Omit<Item, "id">[]) => items.push(...more);
  const on = over(color);
  // In points per millimetre, for a line that fills a height.
  const pt = (mm: number) => round(mm * 2.3);

  if (id === "band" || id === "color") {
    const band = h * (tall ? 0.24 : 0.26);
    if (id === "color") {
      back = color;
      put(words({ text: say.event, x: pad, y: pad, w: w - pad * 2, h: band - pad, size: pt(band * 0.42), bold: true, display: true, color: on }));
      put({ kind: "box", x: pad, y: band + pad * 0.6, w: w - pad * 2, h: h - band - pad * 1.6, color: "#ffffff", round: short * 0.05 } as BoxItem);
    } else {
      put({ kind: "box", x: 0, y: 0, w, h: band, color, round: 0 } as BoxItem);
      put(words({ text: say.event, x: pad, y: band * 0.14, w: w - pad * 2, h: band * 0.72, size: pt(band * 0.42), bold: true, display: true, color: on }));
    }
    const top = band + pad * (id === "color" ? 1.4 : 1);
    const end = h - pad * (id === "color" ? 1.8 : 1);
    const inner = id === "color" ? pad * 1.8 : pad;
    const room = end - top;
    if (code && !tall) {
      const side = Math.min(room * 0.82, w * 0.3);
      const wide = w - inner * 2 - side - pad * 0.6;
      put(words({ text: name, x: inner, y: top, w: wide, h: room * 0.56, size: pt(room * 0.3), bold: true, align: "left", valign: "bottom" }));
      put(words({ text: rest.slice(0, 2).join("\n"), x: inner, y: top + room * 0.6, w: wide, h: room * 0.4, size: pt(room * 0.13), align: "left", valign: "top", color: "#4c485a" }));
      put({ kind: "qr", x: w - inner - side, y: top + (room - side) / 2, w: side, h: side, text: code, color: INK } as CodeItem);
    } else {
      const side = code ? Math.min(room * 0.44, w * 0.5) : 0;
      const free = room - side - (code ? pad * 0.5 : 0);
      put(words({ text: name, x: inner, y: top, w: w - inner * 2, h: free * 0.6, size: pt(free * 0.32), bold: true, valign: "bottom" }));
      put(words({ text: rest.slice(0, 2).join("\n"), x: inner, y: top + free * 0.63, w: w - inner * 2, h: free * 0.37, size: pt(free * 0.14), valign: "top", color: "#4c485a" }));
      if (code) put({ kind: "qr", x: (w - side) / 2, y: end - side, w: side, h: side, text: code, color: INK } as CodeItem);
    }
  } else if (id === "clean") {
    const side = code ? short * 0.3 : 0;
    put({ kind: "box", x: pad, y: pad, w: short * 0.12, h: short * 0.025, color, round: 0 } as BoxItem);
    put(words({ text: say.event, x: pad, y: pad + short * 0.05, w: w - pad * 2, h: h * 0.1, size: pt(h * 0.05), align: "left", bold: true, color: "#4c485a" }));
    put(words({ text: name, x: pad, y: h * 0.24, w: w - pad * 2, h: h * 0.4, size: pt(short * 0.17), bold: true, display: true, align: "left" }));
    put(words({ text: rest.slice(0, 2).join("\n"), x: pad, y: h - pad - h * 0.24, w: w - pad * 2 - (side ? side + pad * 0.5 : 0), h: h * 0.24, size: pt(short * 0.075), align: "left", valign: "bottom", color: "#4c485a" }));
    if (code) put({ kind: "qr", x: w - pad - side, y: h - pad - side, w: side, h: side, text: code, color: INK } as CodeItem);
  } else if (id === "photo") {
    const photo = mark("photo") || name;
    if (tall) {
      const side = Math.min(w * 0.46, h * 0.34);
      put({ kind: "box", x: 0, y: 0, w, h: h * 0.27, color, round: 0 } as BoxItem);
      put(words({ text: say.event, x: pad, y: h * 0.02, w: w - pad * 2, h: h * 0.1, size: pt(h * 0.05), bold: true, display: true, color: on }));
      put({ kind: "box", x: (w - side) / 2 - 1, y: h * 0.13 - 1, w: side + 2, h: side + 2, color: "#ffffff", round: 50 } as BoxItem);
      put({ kind: "photo", x: (w - side) / 2, y: h * 0.13, w: side, h: side, text: photo, round: 50 } as PhotoItem);
      const top = h * 0.13 + side + h * 0.02;
      const mini = code ? h * 0.21 : 0;
      const free = h - pad - mini - top;
      put(words({ text: name, x: pad, y: top, w: w - pad * 2, h: free * 0.58, size: pt(free * 0.32), bold: true }));
      put(words({ text: rest.slice(0, 2).join("\n"), x: pad, y: top + free * 0.6, w: w - pad * 2, h: free * 0.38, size: pt(free * 0.15), valign: "top", color: "#4c485a" }));
      if (code) put({ kind: "qr", x: (w - mini) / 2, y: h - pad * 0.7 - mini, w: mini, h: mini, text: code, color: INK } as CodeItem);
    } else {
      const band = h * 0.18;
      const high = h - band - pad * 2;
      const wide = Math.min(high * 0.8, w * 0.32);
      const left = pad * 2 + wide;
      const mini = code ? high * 0.42 : 0;
      put({ kind: "box", x: 0, y: 0, w, h: band, color, round: 0 } as BoxItem);
      put(words({ text: say.event, x: pad, y: 0, w: w - pad * 2, h: band, size: pt(band * 0.42), bold: true, display: true, color: on }));
      put({ kind: "photo", x: pad, y: band + pad, w: wide, h: high, text: photo, round: 8 } as PhotoItem);
      put(words({ text: name, x: left, y: band + pad, w: w - left - pad, h: high * 0.5, size: pt(high * 0.22), bold: true, align: "left", valign: "top" }));
      put(words({ text: rest.slice(0, 2).join("\n"), x: left, y: band + pad + high * 0.54, w: w - left - pad - (mini ? mini + 1 : 0), h: high * 0.46, size: pt(high * 0.11), align: "left", valign: "bottom", color: "#4c485a" }));
      if (code) put({ kind: "qr", x: w - pad - mini, y: h - pad - mini, w: mini, h: mini, text: code, color: INK } as CodeItem);
    }
  } else if (id === "plain") {
    const lines = Math.max(1, Math.min(4, rest.length));
    const free = h - pad * 2;
    const share = rest.length ? 1.4 / (1.4 + lines) : 1;
    put(words({ text: name, x: pad, y: pad, w: w - pad * 2, h: free * share, size: Math.min(20, pt(free * share * 0.62)), bold: true, align: "left", valign: rest.length ? "bottom" : "middle" }));
    if (rest.length) put(words({ text: rest.slice(0, 4).join("\n"), x: pad, y: pad + free * share, w: w - pad * 2, h: free * (1 - share), size: Math.min(15, pt((free * (1 - share)) / lines) * 0.8), align: "left", valign: "top" }));
  } else if (id === "side") {
    const side = Math.min(h - pad, w * 0.42);
    const left = pad * 0.5 + side + pad * 0.5;
    put({ kind: "qr", x: pad * 0.5, y: (h - side) / 2, w: side, h: side, text: code || name, color: INK } as CodeItem);
    put(words({ text: name, x: left, y: pad, w: w - left - pad, h: (h - pad * 2) * 0.55, size: Math.min(24, pt(h * 0.2)), bold: true, align: "left", valign: "bottom" }));
    put(words({ text: [mark("price"), ...rest].filter(Boolean).slice(0, 2).join("\n"), x: left, y: pad + (h - pad * 2) * 0.58, w: w - left - pad, h: (h - pad * 2) * 0.42, size: Math.min(14, pt(h * 0.12)), align: "left", valign: "top", color: "#4c485a" }));
  } else if (id === "price") {
    const price = mark("price") || rest[0] || "";
    const free = h - pad * 2;
    put(words({ text: name, x: pad, y: pad, w: w - pad * 2, h: free * 0.28, size: Math.min(18, pt(free * 0.15)), bold: true, valign: "middle" }));
    if (price) put(words({ text: price, x: pad, y: pad + free * 0.29, w: w - pad * 2, h: free * (code ? 0.34 : 0.7), size: pt(free * (code ? 0.29 : 0.42)), bold: true, display: true, color }));
    if (code) {
      const y = pad + free * (price ? 0.66 : 0.32);
      put({ kind: "bars", x: pad, y, w: w - pad * 2, h: h - pad - y - free * 0.12, text: code, color: INK } as CodeItem);
      put(words({ text: code, x: pad, y: h - pad - free * 0.11, w: w - pad * 2, h: free * 0.11, size: Math.min(9, pt(free * 0.09)) }));
    }
  } else {
    const free = h - pad * 2;
    put(words({ text: name, x: pad, y: pad, w: w - pad * 2, h: rest.length ? free * 0.66 : free, size: Math.min(40, pt(free * 0.4)), bold: true, display: true, valign: rest.length ? "bottom" : "middle", color: on === "#ffffff" ? color : INK }));
    if (rest.length) put(words({ text: rest[0], x: pad, y: pad + free * 0.69, w: w - pad * 2, h: free * 0.31, size: Math.min(16, pt(free * 0.17)), valign: "top", color: "#4c485a" }));
  }
  return {
    w, h, back,
    items: items
      .filter((item) => !("text" in item) || item.text)
      .map((item, at) => ({ ...item, id: `i${at + 1}`, x: round(item.x), y: round(item.y), w: round(item.w), h: round(item.h) }) as Item),
  };
}

/* ---------- storage ---------- */
const HEX = /^#[\da-f]{6}$/i;
/** Rebuild a design from storage, dropping anything unknown. Null when nothing is left to use. */
export function readDesign(input: unknown): Design | null {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const number = (value: unknown, low: number, high: number, or = low) => (typeof value === "number" && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : or);
  const color = (value: unknown, or = INK) => (typeof value === "string" && HEX.test(value) ? value : or);
  const one = <T extends string>(value: unknown, all: readonly T[]): T => (all.includes(value as T) ? (value as T) : all[0]);
  if (!Array.isArray(raw.items) || typeof raw.w !== "number" || typeof raw.h !== "number") return null;
  const [w, h] = [number(raw.w, 10, 297), number(raw.h, 8, 297)];
  const items: Item[] = [];
  for (const entry of raw.items.slice(0, 60) as Record<string, unknown>[]) {
    if (!entry || typeof entry !== "object") continue;
    const base = { id: newId(items), x: number(entry.x, -300, 300, 0), y: number(entry.y, -300, 300, 0), w: number(entry.w, 1, 400, 20), h: number(entry.h, 0.3, 400, 10) };
    const text = typeof entry.text === "string" ? entry.text.slice(0, 2000) : "";
    if (entry.kind === "text")
      items.push({ ...base, kind: "text", text, size: number(entry.size, 3, 300, 12), bold: !!entry.bold, display: !!entry.display, upper: !!entry.upper, align: one(entry.align, ["center", "left", "right"]), valign: one(entry.valign, ["middle", "top", "bottom"]), color: color(entry.color) });
    else if (entry.kind === "qr" || entry.kind === "bars") items.push({ ...base, kind: entry.kind, text, color: color(entry.color) });
    else if (entry.kind === "photo") items.push({ ...base, kind: "photo", text, round: number(entry.round, 0, 50) });
    else if (entry.kind === "box") items.push({ ...base, kind: "box", color: color(entry.color), round: number(entry.round, 0, 150) });
    else if (entry.kind === "image" && typeof entry.src === "string" && /^data:image\/(png|jpeg);base64,[\w+/=]+$/.test(entry.src)) items.push({ ...base, kind: "image", src: entry.src, fit: one(entry.fit, ["contain", "cover"]) });
  }
  return { w, h, back: color(raw.back, "#ffffff"), items };
}
