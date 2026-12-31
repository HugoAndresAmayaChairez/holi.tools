import { zlibSync } from "fflate";
import { segments } from "../qr/path";
import type { Pen } from "./paint";
import { ITALIC, faceOf, trimFace, type Face, type Faces } from "./type";

/** Pixels ready for the PDF: a JPEG as it is, or raw colour with its transparency. */
export type Pixels =
  | { jpeg: Uint8Array; width: number; height: number; gray?: boolean }
  | { rgba: Uint8ClampedArray; width: number; height: number };
/** What a page of the PDF can draw besides what the preview of a chat needs. */
export interface PagePen extends Pen {
  /** SVG path data, placed in points and drawn at `scale` times its own units. */
  path(d: string, x: number, y: number, scale: number, color: string, evenodd?: boolean): void;
}
/** Draws what our font cannot. `color` says if it keeps its own colours. */
export type Stamp = (words: string, size: number, style: number, width: number) => { pixels: ImageData; color: boolean; rise: number };

const n = (value: number) => String(Math.round(value * 100) / 100);
/** Paths are small numbers that a scale makes large, so they keep more decimals. */
const fine = (value: number) => String(Math.round(value * 1e4) / 1e4);
const hex = (value: number) => value.toString(16).padStart(4, "0");
const utf16 = (text: string) => [...Array(text.length).keys()].map((at) => hex(text.charCodeAt(at))).join("");
const string = (text: string) => `<feff${utf16(text)}>`;
const paint = (color: string) => [1, 3, 5].map((at) => n(parseInt(color.slice(at, at + 2), 16) / 255)).join(" ");
const alpha = (color: string) => (color.length > 7 ? parseInt(color.slice(7, 9), 16) : 255);
const encoder = new TextEncoder();

/** Writes the file piece by piece, so a long chat does not have to fit in memory twice. */
export class Pdf {
  private done: Blob[] = [];
  private parts: Uint8Array[] = [];
  private held = 0;
  private size = 0;
  private places: number[] = [0];
  private pages: number[] = [];
  private outline: { title: string; page: number }[] = [];
  private tree: number;
  private fonts: { id: number; used: Map<number, number> }[];
  private ghost: { id: number; codes: Map<string, number> };
  private images = new Map<string, number>();
  private drawings = new Map<string, { rise: number; ratio: number }>();
  private alphas = new Map<number, number>();

  constructor(private faces: Faces, private stamp: Stamp) {
    this.raw("%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n");
    this.tree = this.id();
    this.fonts = this.used.map(() => ({ id: this.id(), used: new Map() }));
    this.ghost = { id: this.id(), codes: new Map() };
  }

  private get used(): Face[] {
    return this.faces.filter((face): face is Face => !!face);
  }
  private raw(data: string | Uint8Array): void {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    this.parts.push(bytes);
    this.size += bytes.length;
    this.held += bytes.length;
    // Browsers keep large blobs on disk.
    if (this.held > 16_000_000) this.fold();
  }
  private fold(): void {
    this.done.push(new Blob(this.parts as BlobPart[]));
    this.parts = [];
    this.held = 0;
  }
  private id = (): number => this.places.push(0) - 1;
  private object(id: number, body: string, stream?: Uint8Array): number {
    this.places[id] = this.size;
    if (!stream) this.raw(`${id} 0 obj\n${body}\nendobj\n`);
    else {
      this.raw(`${id} 0 obj\n<<${body}/Length ${stream.length}>>stream\n`);
      this.raw(stream);
      this.raw("\nendstream\nendobj\n");
    }
    return id;
  }
  private packed = (id: number, body: string, data: Uint8Array): number => this.object(id, `${body}/Filter/FlateDecode`, zlibSync(data, { level: 6 }));

  has = (key: string): boolean => this.images.has(key);
  image(key: string, pixels: Pixels): void {
    const id = this.id();
    this.images.set(key, id);
    const { width, height } = pixels;
    const shape = `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8`;
    if ("jpeg" in pixels) {
      this.object(id, `${shape}/ColorSpace/Device${pixels.gray ? "Gray" : "RGB"}/Filter/DCTDecode`, pixels.jpeg);
      return;
    }
    const { rgba } = pixels;
    const color = new Uint8Array(width * height * 3);
    const clear = new Uint8Array(width * height);
    let solid = true;
    for (let p = 0, q = 0, r = 0; p < clear.length; p++, q += 4, r += 3) {
      color[r] = rgba[q];
      color[r + 1] = rgba[q + 1];
      color[r + 2] = rgba[q + 2];
      clear[p] = rgba[q + 3];
      if (clear[p] !== 255) solid = false;
    }
    const mask = solid ? "" : `/SMask ${this.packed(this.id(), `${shape}/ColorSpace/DeviceGray`, clear)} 0 R`;
    this.packed(id, `${shape}/ColorSpace/DeviceRGB${mask}`, color);
  }
  /** Letters drawn by the browser: one flat colour seen through their shape. */
  private letters(key: string, pixels: ImageData, color: string): void {
    const { width, height, data } = pixels;
    const clear = new Uint8Array(width * height);
    for (let p = 0; p < clear.length; p++) clear[p] = data[p * 4 + 3];
    const mask = this.packed(this.id(), `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8/ColorSpace/DeviceGray`, clear);
    const id = this.id();
    this.images.set(key, id);
    this.object(id, `/Type/XObject/Subtype/Image/Width 1/Height 1/BitsPerComponent 8/ColorSpace/DeviceRGB/SMask ${mask} 0 R/Interpolate false`, new Uint8Array([1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))));
  }

  mark(title: string): void {
    this.outline.push({ title, page: this.pages.length });
  }

  page(width: number, height: number, draw: (pen: PagePen) => void): void {
    const out: string[] = [];
    const used = new Set<number>();
    const see = new Set<number>();
    const links: string[] = [];
    const fill = (color: string) => {
      const value = alpha(color);
      if (value !== 255) see.add(value);
      return `${value === 255 ? "" : `/A${value} gs `}${paint(color)} rg`;
    };
    const wrap = (color: string, body: string) => out.push(alpha(color) === 255 ? `${fill(color)} ${body}` : `q ${fill(color)} ${body} Q`);
    const place = (id: number, x: number, y: number, wide: number, tall: number) => {
      used.add(id);
      return `${n(wide)} 0 0 ${n(tall)} ${n(x)} ${n(height - y - tall)} cm /I${id} Do`;
    };
    /** Invisible letters over a drawing, so it can be searched and copied. */
    const shadow = (words: string, x: number, y: number, size: number, wide: number, whole: boolean) => {
      const letters = whole ? [words] : [...words];
      const codes = letters.map((letter) => {
        const code = this.ghost.codes.get(letter) ?? this.ghost.codes.size + 1;
        // The invisible font has room for 65,000 different symbols.
        if (code < 0xfffe) this.ghost.codes.set(letter, code);
        return hex(Math.min(code, 0xfffe));
      });
      out.push(`BT 3 Tr /F3 ${n(size)} Tf ${n((wide / (letters.length * size)) * 100)} Tz 1 0 0 1 ${n(x)} ${n(height - y)} Tm <${codes.join("")}> Tj ET`);
    };
    const pen: PagePen = {
      box: (x, y, wide, tall, radius, color, edge) => {
        const path = rounded(x, height - y - tall, wide, tall, Math.min(radius, wide / 2, tall / 2));
        if (edge) out.push(`${paint(edge)} RG 0.6 w`);
        wrap(color, `${path} ${edge ? "B" : "f"}`);
      },
      shape: (points, color) => wrap(color, `${points.map(([x, y], at) => `${n(x)} ${n(height - y)} ${at ? "l" : "m"}`).join(" ")} h f`),
      path: (d, x, y, scale, color, evenodd) => {
        const body = segments(d).map(([kind, ...points]) => (kind === "Z" ? "h" : `${points.map(fine).join(" ")} ${{ M: "m", L: "l", C: "c" }[kind]}`)).join("\n");
        out.push(`q ${fine(scale)} 0 0 ${fine(-scale)} ${fine(x)} ${fine(height - y)} cm ${fill(color)} ${body} ${evenodd ? "f*" : "f"} Q`);
      },
      text: (x, y, words, size, style, color) => {
        const at = faceOf(this.faces, style);
        const face = this.faces[at]!;
        let codes = "";
        for (const letter of words) {
          const code = letter.codePointAt(0)!;
          const glyph = face.glyphs.get(code) ?? 0;
          if (!this.fonts[at].used.has(glyph)) this.fonts[at].used.set(glyph, code);
          codes += hex(glyph);
        }
        out.push(`BT 0 Tr 100 Tz ${paint(color)} rg /F${at === 2 ? 4 : at + 1} ${n(size)} Tf 1 0 ${style & ITALIC ? "0.2" : "0"} 1 ${n(x)} ${n(height - y)} Tm <${codes}> Tj ET`);
      },
      drawn: (x, y, wide, words, size, style, color) => {
        const key = `t ${words} ${n(size)} ${style} ${color}`;
        let drawing = this.drawings.get(key);
        if (!drawing) {
          const { pixels, color: own, rise } = this.stamp(words, size, style, wide);
          drawing = { rise, ratio: pixels.height / pixels.width };
          this.drawings.set(key, drawing);
          if (own) this.image(key, { rgba: pixels.data, width: pixels.width, height: pixels.height });
          else this.letters(key, pixels, color);
        }
        const full = wide + size * 0.4;
        out.push(`q ${place(this.images.get(key)!, x - size * 0.2, y - drawing.rise, full, full * drawing.ratio)} Q`);
        shadow(words, x, y, size, wide, false);
      },
      emoji: (x, y, words, size) => {
        const key = `e ${words}`;
        if (!this.images.has(key)) {
          const { pixels } = this.stamp(words, 0, 0, 0);
          this.image(key, { rgba: pixels.data, width: pixels.width, height: pixels.height });
        }
        out.push(`q ${place(this.images.get(key)!, x, y - size * 0.98, size * 1.25, size * 1.25)} Q`);
        shadow(words, x, y, size, size * 1.25, true);
      },
      picture: (file, x, y, wide, tall, radius) => {
        const id = this.images.get(file);
        if (!id) return false;
        out.push(`q ${rounded(x, height - y - tall, wide, tall, radius)} W n ${place(id, x, y, wide, tall)} Q`);
        return true;
      },
      link: (x, y, wide, tall, url) => {
        let safe = "";
        try {
          safe = new URL(url).href.replace(/[\\()]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`);
        } catch {
          return;
        }
        links.push(`<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${n(x)} ${n(height - y - tall)} ${n(x + wide)} ${n(height - y)}]/A<</S/URI/URI(${safe})>>>>`);
      },
    };
    draw(pen);
    const content = this.packed(this.id(), "", encoder.encode(out.join("\n")));
    for (const value of see) if (!this.alphas.has(value)) this.alphas.set(value, this.object(this.id(), `<</Type/ExtGState/ca ${n(value / 255)}>>`));
    const states = [...see].map((value) => `/A${value} ${this.alphas.get(value)} 0 R`).join("");
    const pictures = [...used].map((id) => `/I${id} ${id} 0 R`).join("");
    this.pages.push(
      this.object(
        this.id(),
        `<</Type/Page/Parent ${this.tree} 0 R/MediaBox[0 0 ${n(width)} ${n(height)}]/Contents ${content} 0 R/Resources<</Font<</F1 ${this.fonts[0].id} 0 R/F2 ${this.fonts[1].id} 0 R/F3 ${this.ghost.id} 0 R${this.fonts[2] ? `/F4 ${this.fonts[2].id} 0 R` : ""}>>/XObject<<${pictures}>>/ExtGState<<${states}>>>>${links.length ? `/Annots[${links.join("")}]` : ""}>>`,
      ),
    );
  }

  private font(id: number, name: string, face: Face, file: number, widths: string, same: string, names: [string, string][]): void {
    const [x0, y0, x1, y1] = face.box;
    const describe = this.object(this.id(), `<</Type/FontDescriptor/FontName/${name}/Flags 32/FontBBox[${[x0, y0, x1, y1].map(n).join(" ")}]/ItalicAngle 0/Ascent ${n(face.ascent)}/Descent ${n(face.descent)}/CapHeight 700/StemV 80/FontFile2 ${file} 0 R>>`);
    const inner = this.object(this.id(), `<</Type/Font/Subtype/CIDFontType2/BaseFont/${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${describe} 0 R${widths}/CIDToGIDMap ${same}>>`);
    const blocks: string[] = [];
    for (let at = 0; at < names.length; at += 100) {
      const some = names.slice(at, at + 100);
      blocks.push(`${some.length} beginbfchar\n${some.map(([code, text]) => `<${code}> <${text}>`).join("\n")}\nendbfchar`);
    }
    const map = this.packed(this.id(), "", encoder.encode(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo <</Registry (Adobe) /Ordering (UCS) /Supplement 0>> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`));
    this.object(id, `<</Type/Font/Subtype/Type0/BaseFont/${name}/Encoding/Identity-H/DescendantFonts[${inner} 0 R]/ToUnicode ${map} 0 R>>`);
  }

  finish(title: string, lang: string): Blob {
    const files = this.used.map((face, at) => {
      const bytes = trimFace(face, this.fonts[at].used.keys());
      return this.packed(this.id(), `/Length1 ${bytes.length}`, bytes);
    });
    this.used.forEach((face, at) => {
      const { id, used } = this.fonts[at];
      this.font(id, `HOLIAA+${["Onest-Regular", "Onest-Bold", "Unbounded-ExtraBold"][at]}`, face, files[at], `/DW 0/W[0[${face.widths.map(n).join(" ")}]]`, "/Identity", [...used].map(([glyph, code]) => [hex(glyph), utf16(String.fromCodePoint(code))]));
    });
    const blank = this.packed(this.id(), "", new Uint8Array((this.ghost.codes.size + 2) * 2));
    this.font(this.ghost.id, "HOLIAB+Onest-Regular", this.faces[0], files[0], "/DW 1000", `${blank} 0 R`, [...this.ghost.codes].map(([text, code]) => [hex(code), utf16(text)]));

    this.object(this.tree, `<</Type/Pages/Count ${this.pages.length}/Kids[${this.pages.map((id) => `${id} 0 R`).join(" ")}]>>`);
    let marks = "";
    if (this.outline.length > 1) {
      const root = this.id();
      const ids = this.outline.map(() => this.id());
      this.outline.forEach(({ title: name, page }, at) =>
        this.object(ids[at], `<</Title${string(name)}/Parent ${root} 0 R${at ? `/Prev ${ids[at - 1]} 0 R` : ""}${at < ids.length - 1 ? `/Next ${ids[at + 1]} 0 R` : ""}/Dest[${this.pages[page]} 0 R/Fit]>>`),
      );
      this.object(root, `<</Type/Outlines/First ${ids[0]} 0 R/Last ${ids.at(-1)} 0 R/Count ${ids.length}>>`);
      marks = `/Outlines ${root} 0 R`;
    }
    const info = this.object(this.id(), `<</Title${string(title)}/Producer(Holi)>>`);
    const root = this.object(this.id(), `<</Type/Catalog/Pages ${this.tree} 0 R/Lang(${lang})/ViewerPreferences<</DisplayDocTitle true>>${marks}>>`);
    const table = this.size;
    this.raw(`xref\n0 ${this.places.length}\n0000000000 65535 f \n${this.places.slice(1).map((place) => `${String(place).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${this.places.length}/Root ${root} 0 R/Info ${info} 0 R>>\nstartxref\n${table}\n%%EOF\n`);
    this.fold();
    return new Blob(this.done, { type: "application/pdf" });
  }
}

function rounded(x: number, y: number, width: number, height: number, r: number): string {
  if (r < 0.1) return `${n(x)} ${n(y)} ${n(width)} ${n(height)} re`;
  const k = r * 0.4477;
  const [x1, y1] = [x + width, y + height];
  const c = (...points: number[]) => `${points.map(n).join(" ")} c`;
  return [
    `${n(x + r)} ${n(y)} m ${n(x1 - r)} ${n(y)} l`, c(x1 - k, y, x1, y + k, x1, y + r),
    `${n(x1)} ${n(y1 - r)} l`, c(x1, y1 - k, x1 - k, y1, x1 - r, y1),
    `${n(x + r)} ${n(y1)} l`, c(x + k, y1, x, y1 - k, x, y1 - r),
    `${n(x)} ${n(y + r)} l`, c(x, y + k, x + k, y, x + r, y), "h",
  ].join(" ");
}
