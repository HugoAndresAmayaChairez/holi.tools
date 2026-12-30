/**
 * A small PDF writer for scenes. Everything stays a vector except an uploaded
 * logo, and the file needs no fonts because text is already outlined.
 */
import { zlibSync } from "fflate";
import { segments } from "./path";
import type { Scene } from "./scene";

export interface Placed {
  scene: Scene;
  /** Distance from the top-left corner of the page, in points. */
  x: number;
  y: number;
  width: number;
}
export interface Sheet {
  items: Placed[];
  /** Cut lines as [x1, y1, x2, y2], in points from the top-left corner. */
  cuts: [number, number, number, number][];
}
/** Pixels of an uploaded logo, four bytes each. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const n = (value: number) => {
  const text = value.toFixed(4).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
};
const rgb = (hex: string) => [1, 3, 5].map((at) => n(parseInt(hex.slice(at, at + 2), 16) / 255)).join(" ");
const matrix = (k: number, x: number, y: number) => `${n(k)} 0 0 ${n(k)} ${n(x)} ${n(y)} cm`;

const cache = new Map<string, string>();
function route(d: string): string {
  const known = cache.get(d);
  if (known !== undefined) return known;
  const text = segments(d)
    .map(([kind, ...points]) => (kind === "Z" ? "h" : `${points.map(n).join(" ")} ${{ M: "m", L: "l", C: "c" }[kind]}`))
    .join("\n");
  if (d.length < 400) cache.set(d, text);
  return text;
}

/** Drawing operators for a scene. `shade` registers a gradient and names it. */
function draw({ scene, x, y, width }: Placed, pageHeight: number, shade: (scene: Scene) => string): string {
  const k = width / scene.width;
  const out = ["q", `${n(k)} 0 0 ${n(-k)} ${n(x)} ${n(pageHeight - y)} cm`];
  const tint = scene.gradient ? shade(scene) : "";
  for (const shape of scene.shapes) {
    out.push("q", matrix(shape.k, shape.x, shape.y));
    if (shape.paint === "ink") {
      if (shape.stroke) throw new Error("Gradient strokes are not drawn");
      // Clip to the shape, then go back to scene units, where the gradient lives.
      out.push(route(shape.d), shape.evenodd ? "W* n" : "W n");
      out.push(matrix(1 / shape.k, -shape.x / shape.k, -shape.y / shape.k), `/${tint} sh`);
    } else if (shape.stroke) {
      out.push(`${rgb(shape.paint)} RG ${n(shape.stroke)} w 1 J 1 j`, route(shape.d), "S");
    } else {
      out.push(`${rgb(shape.paint)} rg`, route(shape.d), shape.evenodd ? "f*" : "f");
    }
    out.push("Q");
  }
  if (scene.image) {
    const { x: left, y: top, size } = scene.image;
    out.push("q", `${n(size)} 0 0 ${n(-size)} ${n(left)} ${n(top + size)} cm`, "/Logo Do", "Q");
  }
  out.push("Q");
  return out.join("\n");
}

export function buildPdf(size: [number, number], sheets: Sheet[], title: string, logo?: Pixels): Uint8Array {
  const encoder = new TextEncoder();
  const objects: Uint8Array[] = [];
  const join = (...parts: Uint8Array[]) => {
    const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    return all;
  };
  /** Add an object and return its number. */
  const add = (body: string | Uint8Array) => objects.push(typeof body === "string" ? encoder.encode(body) : body);
  const stream = (dict: string, data: Uint8Array) => {
    const packed = zlibSync(data);
    return add(
      join(encoder.encode(`<< ${dict} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`), packed, encoder.encode("\nendstream")),
    );
  };

  const catalog = add("");
  const pages = add("");
  const hex = [...title].flatMap((letter) => letter.split("")).map((unit) => unit.charCodeAt(0).toString(16).padStart(4, "0")).join("");
  const info = add(`<< /Title <feff${hex}> /Creator (holi.tools) /Producer (Holi) >>`);

  let picture = 0;
  if (logo) {
    const count = logo.width * logo.height;
    const color = new Uint8Array(count * 3);
    const alpha = new Uint8Array(count);
    for (let at = 0; at < count; at++) {
      color.set(logo.data.subarray(at * 4, at * 4 + 3), at * 3);
      alpha[at] = logo.data[at * 4 + 3];
    }
    const box = `/Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /BitsPerComponent 8`;
    const mask = stream(`${box} /ColorSpace /DeviceGray`, alpha);
    picture = stream(`${box} /ColorSpace /DeviceRGB /SMask ${mask} 0 R`, color);
  }

  const shades = new Map<string, string>();
  const shade = ({ gradient }: Scene) => {
    const g = gradient!;
    const key = JSON.stringify(g);
    const known = shades.get(key);
    if (known) return known.split(" ")[0];
    const half = g.size / 2;
    const coords =
      g.kind === "linear"
        ? [g.x, g.y, g.x + g.size, g.y + g.size]
        : [g.x + half, g.y + half, 0, g.x + half, g.y + half, g.size * 0.72];
    const id = add(
      `<< /ShadingType ${g.kind === "linear" ? 2 : 3} /ColorSpace /DeviceRGB /Coords [${coords.map(n).join(" ")}] /Function << /FunctionType 2 /Domain [0 1] /C0 [${rgb(g.from)}] /C1 [${rgb(g.to)}] /N 1 >> /Extend [true true] >>`,
    );
    const name = `Tinta${shades.size}`;
    shades.set(key, `${name} ${id}`);
    return name;
  };

  const contents = sheets.map((sheet) => {
    const lines = sheet.cuts.map(([x1, y1, x2, y2]) => `${n(x1)} ${n(size[1] - y1)} m ${n(x2)} ${n(size[1] - y2)} l`);
    const cuts = lines.length ? ["q 0.7 0.7 0.75 RG 0.5 w [3 3] 0 d", ...lines, "S Q"] : [];
    const text = [...cuts, ...sheet.items.map((item) => draw(item, size[1], shade))].join("\n");
    return stream("", encoder.encode(text));
  });
  const tints = [...shades.values()].map((entry) => entry.split(" ")).map(([name, id]) => `/${name} ${id} 0 R`);
  const resources = add(
    `<< ${tints.length ? `/Shading << ${tints.join(" ")} >>` : ""} ${picture ? `/XObject << /Logo ${picture} 0 R >>` : ""} >>`,
  );
  const kids = contents.map((content) =>
    add(
      `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${n(size[0])} ${n(size[1])}] /Resources ${resources} 0 R /Contents ${content} 0 R >>`,
    ),
  );
  objects[catalog - 1] = encoder.encode(`<< /Type /Catalog /Pages ${pages} 0 R >>`);
  objects[pages - 1] = encoder.encode(`<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] >>`);

  const parts: Uint8Array[] = [encoder.encode("%PDF-1.4\n%\u00e2\u00e3\n")];
  let position = parts[0].length;
  const offsets: number[] = [];
  const push = (part: Uint8Array) => {
    parts.push(part);
    position += part.length;
  };
  objects.forEach((body, at) => {
    offsets.push(position);
    push(encoder.encode(`${at + 1} 0 obj\n`));
    push(body);
    push(encoder.encode("\nendobj\n"));
  });
  const table = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  push(
    encoder.encode(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${position}\n%%EOF\n`,
    ),
  );
  return join(...parts);
}

async function pixels(href: string): Promise<Pixels> {
  const image = new Image();
  image.src = href;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("Canvas");
  pen.drawImage(image, 0, 0);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

export async function sheetsPdf(size: [number, number], sheets: Sheet[], title: string): Promise<Blob> {
  const image = sheets[0]?.items[0]?.scene.image;
  const file = buildPdf(size, sheets, title, image && (await pixels(image.href)));
  return new Blob([file as BlobPart], { type: "application/pdf" });
}

/** One scene on a page of its own size. `width` is in points. */
export function scenePdf(scene: Scene, width: number, title: string): Promise<Blob> {
  const height = (width * scene.height) / scene.width;
  return sheetsPdf([width, height], [{ items: [{ scene, x: 0, y: 0, width }], cuts: [] }], title);
}
