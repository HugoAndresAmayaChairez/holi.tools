import { t } from "../i18n";
export type Level = "L" | "M" | "Q" | "H";
export type Fill = "solid" | "linear" | "radial";
export type FrameKind = "none" | "bottom" | "top" | "border";

export interface Design {
  body: string;
  frame: string;
  ball: string;
  ink: string;
  ink2: string;
  fill: Fill;
  /** Empty means a transparent background. */
  paper: string;
  margin: number;
  level: Level;
  /** Icon id, "file" for an uploaded picture, or empty. */
  logo: string;
  /** Data URL of the uploaded picture. */
  logoFile: string;
  logoSize: number;
  label: FrameKind;
  labelText: string;
}

export const DEFAULT_DESIGN: Design = {
  body: "capsule",
  frame: "rounded",
  ball: "rounded",
  ink: "#4b3fd0",
  ink2: "#c8341f",
  fill: "solid",
  paper: "#ffffff",
  margin: 4,
  level: "M",
  logo: "",
  logoFile: "",
  logoSize: 22,
  label: "bottom",
  labelText: t("Escanéame"),
};

export const BODIES: [id: string, name: string][] = [
  ["square", t("Cuadros")],
  ["capsule", t("Suave")],
  ["dots", t("Puntos")],
  ["pixel", t("Mosaico")],
  ["water", t("Barras")],
  ["chain", t("Cadena")],
  ["classy-rounded", t("Escamas")],
  ["leaf", t("Hojas")],
  ["hexagon", t("Hexágonos")],
  ["octagon", t("Octágonos")],
  ["clover", t("Tréboles")],
  ["plus", t("Cruces")],
  ["diamond", t("Rombos")],
  ["tiny-dots", t("Puntos finos")],
  ["heart", t("Corazones")],
  ["star", t("Estrellas")],
];

export const FRAMES: [id: string, name: string][] = [
  ["square", t("Recto")],
  ["rounded", t("Redondo")],
  ["circle", t("Círculo")],
  ["cushion", t("Cojín")],
  ["leaf", t("Hoja")],
  ["bevel", t("Bisel")],
  ["flux", t("Grueso")],
  ["clover-frame", t("Trébol")],
];

export const BALLS: [id: string, name: string][] = [
  ["square", t("Cuadro")],
  ["rounded", t("Redondo")],
  ["circle", t("Círculo")],
  ["cushion", t("Cojín")],
  ["leaf", t("Hoja")],
  ["shield", t("Escudo")],
  ["octagon", t("Octágono")],
  ["hexagon", t("Hexágono")],
  ["diamond", t("Rombo")],
  ["star", t("Estrella")],
  ["heart", t("Corazón")],
  ["clover", t("Trébol")],
];

export const INKS: [color: string, name: string][] = [
  ["#17151f", t("Negro")],
  ["#4b3fd0", t("Violeta")],
  ["#c8341f", t("Rojo")],
  ["#0f7a3d", t("Verde")],
  ["#0b63b5", t("Azul")],
];

export const PAPERS: [color: string, name: string][] = [
  ["#ffffff", t("Blanco")],
  ["#ffd23f", t("Amarillo")],
  ["#ffd9e7", t("Rosa")],
  ["#d5f0df", t("Menta")],
  ["", t("Transparente")],
];

/** Icons in a 24 by 24 box. Filled ones close their shape. */
export const LOGOS: { id: string; name: string; d: string; filled?: boolean }[] = [
  { id: "", name: t("Sin logo"), d: "M6 6l12 12M18 6L6 18" },
  {
    id: "heart",
    name: t("Corazón"),
    d: "M12 19.500S4 14.5 4 9.300A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.300c0 5.2-8 10.2-8 10.200z",
    filled: true,
  },
  {
    id: "star",
    name: t("Estrella"),
    d: "M12 4l2.5 5.2 5.7.8-4.1 4 1 5.700L12 17l-5.1 2.7 1-5.7-4.1-4 5.7-.8z",
    filled: true,
  },
  {
    id: "cup",
    name: t("Taza"),
    d: "M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.500h1.500a2.5 2.5 0 0 1 0 5h-1.800M8.5 3.500v2.500M12.5 3.500v2.5",
  },
  { id: "wifi", name: t("Wifi"), d: "M3 9a13 13 0 0 1 18 0M6.5 12.500a8 8 0 0 1 11 0M10 16a3 3 0 0 1 4 0M12 19.500v.01" },
  { id: "bag", name: t("Bolsa"), d: "M5 8h14l-1 12H6zM9 10.500V7a3 3 0 0 1 6 0v3.5" },
  { id: "food", name: t("Cubiertos"), d: "M7 4v5a2.5 2.5 0 0 0 5 0V4M9.5 4v16M17 20V4c-2 1.5-2.5 4-2.5 8H17" },
];

export const PRESETS: { id: string; name: string; design: Partial<Design> }[] = [
  { id: "holi", name: t("Holi"), design: { body: "capsule", frame: "rounded", ball: "rounded", ink: "#4b3fd0", paper: "#ffffff", fill: "solid" } },
  { id: "classic", name: t("Clásica"), design: { body: "square", frame: "square", ball: "square", ink: "#17151f", paper: "#ffffff", fill: "solid" } },
  { id: "bubble", name: t("Burbuja"), design: { body: "dots", frame: "circle", ball: "circle", ink: "#0b63b5", ink2: "#0f7a3d", paper: "#dfe9ff", fill: "linear" } },
  { id: "sun", name: t("Sol"), design: { body: "water", frame: "cushion", ball: "cushion", ink: "#17151f", paper: "#ffd23f", fill: "solid" } },
  { id: "garden", name: t("Jardín"), design: { body: "classy-rounded", frame: "leaf", ball: "leaf", ink: "#0f7a3d", paper: "#d5f0df", fill: "solid" } },
  { id: "fire", name: t("Fuego"), design: { body: "octagon", frame: "bevel", ball: "octagon", ink: "#c8341f", ink2: "#4b3fd0", paper: "#ffffff", fill: "radial" } },
];

export const HEX = /^#[\da-f]{6}$/i;
/** A logo hides modules, so those codes always carry the strongest correction. */
export const levelOf = (design: Design): Level => (hasLogo(design) ? "H" : design.level);
export const hasLogo = (design: Design): boolean =>
  design.logo === "file" ? !!design.logoFile : !!design.logo;

/** Rebuild a design from storage or a backup file, dropping anything unknown. */
export function readDesign(input: unknown): Design {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const base = DEFAULT_DESIGN;
  const pick = <T extends string>(key: keyof Design, allowed: readonly string[]): T =>
    (allowed.includes(raw[key] as string) ? raw[key] : base[key]) as T;
  const color = (key: "ink" | "ink2" | "paper", empty = false) => {
    const text = raw[key];
    return typeof text === "string" && (HEX.test(text) || (empty && text === "")) ? text : base[key];
  };
  const number = (key: "margin" | "logoSize", low: number, high: number) => {
    const found = Number(raw[key] ?? base[key]);
    return Number.isFinite(found) ? Math.min(high, Math.max(low, Math.round(found))) : base[key];
  };
  const file = typeof raw.logoFile === "string" && /^data:image\/(png|jpeg);base64,[\w+/=]+$/.test(raw.logoFile);
  return {
    body: pick("body", BODIES.map(([id]) => id)),
    frame: pick("frame", FRAMES.map(([id]) => id)),
    ball: pick("ball", BALLS.map(([id]) => id)),
    ink: color("ink"),
    ink2: color("ink2"),
    paper: color("paper", true),
    fill: pick<Fill>("fill", ["solid", "linear", "radial"]),
    margin: number("margin", 0, 8),
    level: pick<Level>("level", ["L", "M", "Q", "H"]),
    logo: pick("logo", [...LOGOS.map((logo) => logo.id), ...(file ? ["file"] : [])]),
    logoFile: file ? (raw.logoFile as string) : "",
    logoSize: number("logoSize", 14, 28),
    label: pick<FrameKind>("label", ["none", "bottom", "top", "border"]),
    labelText: typeof raw.labelText === "string" ? raw.labelText.slice(0, 24) : base.labelText,
  };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast of the lighter ink against the paper, and whether ink is darker. */
export function contrast(design: Design): { ratio: number; dark: boolean } {
  const paper = luminance(design.paper || "#ffffff");
  const inks = [design.ink, ...(design.fill === "solid" ? [] : [design.ink2])].map(luminance);
  const ratio = Math.min(
    ...inks.map((ink) => (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05)),
  );
  return { ratio, dark: inks.every((ink) => ink < paper) };
}
