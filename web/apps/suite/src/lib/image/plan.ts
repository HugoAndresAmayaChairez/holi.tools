import { LOCALE, t } from "../i18n";
/** What to do with each photo: pure decisions, no pixels. */
export type Format = "same" | "jpg" | "webp" | "avif" | "png";
export type Encoded = Exclude<Format, "same">;

export interface Settings {
  format: Format;
  /** Aim for a quality, or for a maximum weight. */
  aim: "quality" | "weight";
  quality: number;
  /** Kilobytes of 1000 bytes, as desktops and forms count them. */
  weight: number;
  /** Longest allowed width and height in pixels; 0 leaves it free. */
  width: number;
  height: number;
}
export const DEFAULTS: Settings = { format: "same", aim: "quality", quality: 80, weight: 300, width: 0, height: 0 };

export const GOALS: { id: string; name: string; note: string; settings: Settings }[] = [
  { id: "light", name: t("Aligerar"), note: t("Mismo formato y tamaño, mucho menos peso."), settings: DEFAULTS },
  { id: "web", name: t("Página web"), note: t("WebP de hasta 1920 px por lado."), settings: { ...DEFAULTS, format: "webp", quality: 78, width: 1920, height: 1920 } },
  { id: "mail", name: t("Correo o trámite"), note: t("JPG de menos de 500 KB, para formularios con límite."), settings: { ...DEFAULTS, format: "jpg", aim: "weight", weight: 500, width: 2000, height: 2000 } },
  { id: "best", name: t("Sin pérdida"), note: t("PNG con cada píxel intacto."), settings: { ...DEFAULTS, format: "png", quality: 100 } },
];
export const goalOf = (settings: Settings) =>
  GOALS.find((goal) => (Object.keys(DEFAULTS) as (keyof Settings)[]).every((key) => goal.settings[key] === settings[key]
    || (key === "weight" && settings.aim === "quality") || (key === "quality" && settings.aim === "weight")));

/** Part of the turned photo to keep, from 0 to 1. */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Edit {
  /** Quarter turns to the right. */
  turn: 0 | 1 | 2 | 3;
  mirror: boolean;
  crop: Crop;
  ratio: string;
  /** Exact pixels to leave with, such as the size a social network asks for. */
  size?: Size;
  /** Remove the background; an empty colour leaves it transparent. */
  cut?: { subject: Subject; color: string; strokes: Stroke[] };
  /** Parts to hide, measured on the photo as it was opened. */
  covers?: Crop[];
  cover?: CoverStyle;
}
/** What to keep when the background goes away. "auto" looks for a face. */
export type Subject = "auto" | "person" | "thing";
export type CoverStyle = "pixels" | "blur" | "solid";
/** A pass of the brush over the cut-out: bring the photo back, or remove more. */
export interface Stroke {
  keep: boolean;
  /** Radius, as a fraction of the longest side. */
  size: number;
  /** x, y, x, y… from 0 to 1 on the photo as it was opened. */
  points: number[];
}
export const WHOLE: Crop = { x: 0, y: 0, width: 1, height: 1 };
export const UNTOUCHED: Edit = { turn: 0, mirror: false, crop: WHOLE, ratio: "free" };

export const RATIOS: { id: string; name: string; value: number }[] = [
  { id: "free", name: t("Libre"), value: 0 },
  { id: "1:1", name: "1:1", value: 1 },
  { id: "4:5", name: "4:5", value: 4 / 5 },
  { id: "9:16", name: "9:16", value: 9 / 16 },
  { id: "3:2", name: "3:2", value: 3 / 2 },
  { id: "4:3", name: "4:3", value: 4 / 3 },
  { id: "16:9", name: "16:9", value: 16 / 9 },
  { id: "3:1", name: "3:1", value: 3 },
];

/** Sizes that social networks ask for (checked December 2026). */
export const SOCIAL: { id: string; name: string; width: number; height: number }[] = [
  { id: "ig-portrait", name: t("Instagram, publicación vertical"), width: 1080, height: 1350 },
  { id: "ig-tall", name: t("Instagram, vertical 3:4"), width: 1080, height: 1440 },
  { id: "square", name: t("Publicación cuadrada"), width: 1080, height: 1080 },
  { id: "story", name: t("Historia, reel o TikTok"), width: 1080, height: 1920 },
  { id: "profile", name: t("Foto de perfil"), width: 800, height: 800 },
  { id: "link", name: t("Facebook o LinkedIn, enlace"), width: 1200, height: 630 },
  { id: "fb-cover", name: t("Facebook, portada"), width: 1640, height: 624 },
  { id: "x-post", name: t("X, publicación"), width: 1600, height: 900 },
  { id: "x-cover", name: t("X, encabezado"), width: 1500, height: 500 },
  { id: "in-cover", name: t("LinkedIn, portada personal"), width: 1584, height: 396 },
  { id: "yt", name: t("YouTube, miniatura"), width: 1280, height: 720 },
];

export interface Size {
  width: number;
  height: number;
}
/** Always plain numbers: a bitmap given as the size does not spread its own. */
export const turned = ({ width, height }: Size, turn: number): Size => (turn % 2 ? { width: height, height: width } : { width, height });

/** The largest centred crop with a ratio, in a photo of this size. */
export function centred(size: Size, ratio: number): Crop {
  if (!ratio) return WHOLE;
  const now = size.width / size.height;
  const width = now > ratio ? ratio / now : 1;
  const height = now > ratio ? 1 : now / ratio;
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

/** Turn a quarter to the right, taking the crop along. */
export function turnRight(edit: Edit): Edit {
  const { x, y, width, height } = edit.crop;
  return {
    ...edit,
    // The mirror is applied last, so under it a right turn undoes a left one.
    turn: ((edit.turn + (edit.mirror ? 3 : 1)) % 4) as Edit["turn"],
    crop: { x: 1 - y - height, y: x, width: height, height: width },
    ratio: edit.crop.width === 1 && edit.crop.height === 1 ? edit.ratio : "free",
    size: undefined,
  };
}
export const flip = (edit: Edit): Edit => ({
  ...edit,
  mirror: !edit.mirror,
  crop: { ...edit.crop, x: 1 - edit.crop.x - edit.crop.width },
});

/** Where a part of the opened photo is once turned and mirrored, and back. */
export function seen({ x, y, width, height }: Crop, { turn, mirror }: Pick<Edit, "turn" | "mirror">): Crop {
  let part = { x, y, width, height };
  for (let at = 0; at < turn; at++) part = { x: 1 - part.y - part.height, y: part.x, width: part.height, height: part.width };
  return mirror ? { ...part, x: 1 - part.x - part.width } : part;
}
export function unseen(part: Crop, { turn, mirror }: Pick<Edit, "turn" | "mirror">): Crop {
  let back = mirror ? { ...part, x: 1 - part.x - part.width } : { ...part };
  for (let at = 0; at < turn; at++) back = { x: back.y, y: 1 - back.x - back.width, width: back.height, height: back.width };
  return back;
}

/** Drag a side, a corner ("nw") or the whole crop ("") by a fraction of the photo. */
export function dragCrop(start: Crop, grip: string, dx: number, dy: number, ratio = 0, size: Size = { width: 1, height: 1 }): Crop {
  const least = 0.03;
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  if (!grip) {
    return { ...start, x: clamp(start.x + dx, 0, 1 - start.width), y: clamp(start.y + dy, 0, 1 - start.height) };
  }
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (grip.includes("w")) left = clamp(left + dx, 0, right - least);
  if (grip.includes("e")) right = clamp(right + dx, left + least, 1);
  if (grip.includes("n")) top = clamp(top + dy, 0, bottom - least);
  if (grip.includes("s")) bottom = clamp(bottom + dy, top + least, 1);
  if (!ratio) return { x: left, y: top, width: right - left, height: bottom - top };

  // Fractions of width and height measure different lengths, so compare them in pixels.
  const shape = (ratio * size.height) / size.width;
  const roomX = grip.includes("w") ? right : grip.includes("e") ? 1 - left : 1;
  const roomY = grip.includes("n") ? bottom : grip.includes("s") ? 1 - top : 1;
  let width = grip === "n" || grip === "s" ? (bottom - top) * shape : right - left;
  if (grip.length === 2) width = Math.max(width, (bottom - top) * shape);
  width = Math.max(least, Math.min(width, roomX, roomY * shape));
  const height = width / shape;
  const middleX = start.x + start.width / 2;
  const middleY = start.y + start.height / 2;
  const x = grip.includes("w") ? right - width : grip.includes("e") ? left : clamp(middleX - width / 2, 0, 1 - width);
  const y = grip.includes("n") ? bottom - height : grip.includes("s") ? top : clamp(middleY - height / 2, 0, 1 - height);
  return { x, y, width, height };
}

/** Pixels of the crop, and the size it leaves with. Photos never grow. */
export function outputOf(source: Size, edit: Edit, settings: Pick<Settings, "width" | "height">): { from: Crop; size: Size } {
  const whole = turned(source, edit.turn);
  const x = Math.min(whole.width - 1, Math.round(edit.crop.x * whole.width));
  const y = Math.min(whole.height - 1, Math.round(edit.crop.y * whole.height));
  const width = Math.max(1, Math.min(whole.width - x, Math.round(edit.crop.width * whole.width)));
  const height = Math.max(1, Math.min(whole.height - y, Math.round(edit.crop.height * whole.height)));
  if (edit.size) return { from: { x, y, width, height }, size: edit.size };
  const scale = Math.min(1, settings.width ? settings.width / width : 1, settings.height ? settings.height / height : 1);
  return {
    from: { x, y, width, height },
    size: { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) },
  };
}

const TYPES: Record<string, Encoded> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" };
export const MIME: Record<Encoded, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif" };

/** Sources we cannot write, such as GIF or SVG, keep their transparency as PNG. */
export const formatOf = (format: Format, type: string): Encoded =>
  format !== "same" ? format : TYPES[type] ?? (/gif|svg/.test(type) ? "png" : "jpg");

/** The format a photo leaves in. Removing the background needs one with transparency. */
export const outputFormat = (format: Format, type: string, edit: Pick<Edit, "cut">): Encoded => {
  const made = formatOf(format, type);
  return format === "same" && made === "jpg" && edit.cut?.color === "" ? "png" : made;
};

/** Palette size for a PNG quality; 100 keeps every pixel. */
export const colorsOf = (quality: number): number =>
  quality >= 100 ? 0 : Math.min(256, Math.max(8, Math.round((quality / 95) ** 2 * 256)));

/**
 * The best quality that stays under a weight. When even the lowest does not fit,
 * the photo shrinks a step and the search starts again.
 */
export async function underWeight<T extends { size: number }>(
  limit: number,
  encode: (quality: number, scale: number) => Promise<T>,
  /** Off when the size in pixels is a promise: then only the quality goes down. */
  shrink = true,
): Promise<{ made: T; quality: number; scale: number; fits: boolean }> {
  let scale = 1;
  for (let round = 0; ; round++) {
    let low = 30;
    let high = 95;
    let best = { made: await encode(low, scale), quality: low };
    if (best.made.size <= limit) {
      while (high - low > 3) {
        const middle = Math.round((low + high) / 2);
        const made = await encode(middle, scale);
        if (made.size <= limit) {
          best = { made, quality: middle };
          low = middle;
        } else high = middle;
      }
      return { ...best, scale, fits: true };
    }
    if (!shrink || round === 5) return { ...best, scale, fits: false };
    scale *= Math.max(0.35, Math.min(0.9, Math.sqrt(limit / best.made.size)));
  }
}

export function bytes(size: number): string {
  if (size < 1000) return `${size} B`;
  if (size < 1e6) return `${Math.round(size / 1000)} KB`;
  return `${(size / 1e6).toLocaleString(LOCALE, { maximumFractionDigits: size < 1e7 ? 1 : 0 })} MB`;
}
/** Change in weight as people read it: "72 % menos". */
export function change(before: number, after: number): string {
  if (!before) return "";
  const part = Math.min(99, Math.round((1 - after / before) * 100));
  return part === 0 ? t("igual de pesada") : part > 0 ? t("{0} % menos", part) : t("{0} % más", -part);
}

/** File names without repeats, with the new extension. */
export function names(sources: { name: string; format: Encoded }[]): string[] {
  const used = new Set<string>();
  return sources.map(({ name, format }) => {
    const base = name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "-") || "foto";
    let next = `${base}.${format}`;
    for (let copy = 2; used.has(next.toLowerCase()); copy++) next = `${base}-${copy}.${format}`;
    used.add(next.toLowerCase());
    return next;
  });
}
