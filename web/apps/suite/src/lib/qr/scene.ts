/**
 * The picture of a code as plain shapes. The preview, every export format and
 * the read check start from the same scene, so they cannot drift apart.
 */
import { type Design, hasLogo, LOGOS } from "./design";

export interface Paths {
  size: number;
  clear: number;
  body: string;
  frame: string;
  ball: string;
}
export interface Outline {
  width: number;
  d: string;
}
export interface Shape {
  d: string;
  x: number;
  y: number;
  k: number;
  /** A hex colour, or "ink" to use the scene's gradient. */
  paint: string;
  evenodd?: boolean;
  /** Line width in the shape's own units; draws the outline instead of filling. */
  stroke?: number;
  /** Part of the code itself, which the preview animates. */
  code?: boolean;
}
export interface Gradient {
  kind: "linear" | "radial";
  from: string;
  to: string;
  x: number;
  y: number;
  size: number;
}
export interface Scene {
  width: number;
  height: number;
  shapes: Shape[];
  gradient?: Gradient;
  image?: { x: number; y: number; size: number; href: string };
}

export function box(w: number, h: number, r: number): string {
  if (!r) return `M0 0H${w}V${h}H0Z`;
  return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
}

/** Compose one code. Without paths only its empty frame is drawn. */
export function codeScene(paths: Paths | null, design: Design, label: Outline | null): Scene {
  const size = paths?.size ?? 25;
  const side = size + design.margin * 2;
  const framed = design.label !== "none";
  const edge = framed ? 1.4 : 0;
  const band = framed && design.label !== "border" ? side * 0.17 : 0;
  const top = design.label === "top" ? band : 0;
  const width = side + edge * 2;
  const height = width + band;
  const shapes: Shape[] = [];
  const paperBox = box(side, side, framed ? 1.8 : 0);

  if (framed && !design.paper) {
    // Nothing behind the code: draw the frame as a ring so it stays see-through.
    const inner = `M${edge} ${edge + top}h${side}v${side}h${-side}z`;
    shapes.push({ d: box(width, height, 3) + inner, x: 0, y: 0, k: 1, paint: design.ink, evenodd: true });
  } else if (framed) {
    shapes.push({ d: box(width, height, 3), x: 0, y: 0, k: 1, paint: design.ink });
  }
  if (design.paper) shapes.push({ d: paperBox, x: edge, y: edge + top, k: 1, paint: design.paper });
  if (band && label?.d) {
    const text = Math.min(band * 0.48, (width * 0.86) / label.width);
    const middle = design.label === "top" ? edge + band * 0.46 : edge + side + band * 0.54;
    shapes.push({
      d: label.d,
      x: (width - label.width * text) / 2,
      y: middle + text * 0.35,
      k: text,
      paint: design.paper || "#ffffff",
    });
  }

  const x = edge + design.margin;
  const y = x + top;
  const scene: Scene = { width, height, shapes };
  if (!paths) return scene;
  const paint = design.fill === "solid" ? design.ink : "ink";
  if (design.fill !== "solid") {
    scene.gradient = { kind: design.fill, from: design.ink, to: design.ink2, x, y, size };
  }
  shapes.push(
    { d: paths.body, x, y, k: 1, paint, code: true },
    { d: paths.frame, x, y, k: 1, paint, evenodd: true, code: true },
    { d: paths.ball, x, y, k: 1, paint, code: true },
  );
  if (hasLogo(design) && paths.clear) {
    const logo = paths.clear * 0.8;
    const at = (size - logo) / 2;
    if (design.logo === "file") {
      scene.image = { x: x + at, y: y + at, size: logo, href: design.logoFile };
    } else {
      const icon = LOGOS.find((item) => item.id === design.logo);
      if (icon) {
        const base = { d: icon.d, x: x + at, y: y + at, k: logo / 24, paint: design.ink };
        if (icon.filled) shapes.push(base);
        shapes.push({ ...base, stroke: 2 });
      }
    }
  }
  return scene;
}

/** Break a title into lines no wider than `limit` em. */
export function wrap(text: string, limit: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && measure(joined) <= limit) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

/** A printable sign: the title above the code, in the proportions of A4. */
export function posterScene(paths: Paths | null, design: Design, title: Outline[]): Scene {
  const width = 210;
  const height = 297;
  const pad = 18;
  const ink = design.ink;
  const paper = design.paper || "#ffffff";
  const code = codeScene(paths, { ...design, label: "none", paper }, null);
  const side = width - pad * 2;
  const k = side / code.width;
  const widest = Math.max(0.1, ...title.map((line) => line.width));
  const room = height - pad * 2 - side - 14;
  const text = Math.min(38, side / widest, room / Math.max(1, title.length * 1.02));
  const y = height - pad - side;
  const shapes: Shape[] = [
    { d: box(width, height, 0), x: 0, y: 0, k: 1, paint: ink },
    ...title.map((line, at) => ({ d: line.d, x: pad, y: pad + text * (0.78 + at * 1.02), k: text, paint: paper })),
    { d: box(side, side, 9), x: pad, y, k: 1, paint: paper },
    ...code.shapes.slice(1).map((shape) => ({ ...shape, x: pad + shape.x * k, y: y + shape.y * k, k: shape.k * k })),
  ];
  const { gradient, image } = code;
  return {
    width,
    height,
    shapes,
    gradient: gradient && { ...gradient, x: pad + gradient.x * k, y: y + gradient.y * k, size: gradient.size * k },
    image: image && { ...image, x: pad + image.x * k, y: y + image.y * k, size: image.size * k },
  };
}

const n = (value: number) => String(Math.round(value * 1e4) / 1e4);

/**
 * SVG text of a scene. `id` keeps gradients apart when a page shows several.
 * Every string in a scene is a path, a checked colour or a checked data URL.
 */
export function toSvg(scene: Scene, id = "tinta", pixels?: number): string {
  const { width, height, gradient: g, image } = scene;
  const size = pixels ? ` width="${pixels}" height="${Math.round((pixels * height) / width)}"` : "";
  let defs = "";
  if (g) {
    const stops = `<stop offset="0" stop-color="${g.from}"/><stop offset="1" stop-color="${g.to}"/>`;
    defs =
      g.kind === "linear"
        ? `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(g.x)}" y1="${n(g.y)}" x2="${n(g.x + g.size)}" y2="${n(g.y + g.size)}">${stops}</linearGradient></defs>`
        : `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(g.x + g.size / 2)}" cy="${n(g.y + g.size / 2)}" r="${n(g.size * 0.72)}">${stops}</radialGradient></defs>`;
  }
  const draw = (shape: Shape) => {
    // A gradient lives in scene units, so gradient shapes undo their own transform.
    const paint = shape.paint === "ink" ? `url(#${id}-t)` : shape.paint;
    const look = shape.stroke
      ? `fill="none" stroke="${paint}" stroke-width="${shape.stroke}" stroke-linecap="round" stroke-linejoin="round"`
      : `fill="${paint}"${shape.evenodd ? ' fill-rule="evenodd"' : ""}`;
    return `<path${shape.code ? ' class="c"' : ""} transform="translate(${n(shape.x)} ${n(shape.y)}) scale(${n(shape.k)})" ${look} d="${shape.d}"/>`;
  };
  const first = scene.shapes.find((shape) => shape.paint === "ink");
  if (g && first) {
    // Same gradient expressed in the code's own units.
    const inverse = `translate(${n(-first.x / first.k)} ${n(-first.y / first.k)}) scale(${1 / first.k})`;
    const tag = g.kind === "linear" ? "linearGradient" : "radialGradient";
    defs = defs.replace("</defs>", `<${tag} id="${id}-t" href="#${id}" xlink:href="#${id}" gradientTransform="${inverse}"/></defs>`);
  }
  const picture = image
    ? `<image x="${n(image.x)}" y="${n(image.y)}" width="${n(image.size)}" height="${n(image.size)}" href="${image.href}" xlink:href="${image.href}"/>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${n(width)} ${n(height)}"${size}>${defs}${scene.shapes.map(draw).join("")}${picture}</svg>`;
}
