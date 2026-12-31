import { joinPictures, joinRows, bodySize, layPage, type PageParts } from "../../lib/pdf/word";
import type { PageOut, Shot } from "../../lib/pdf/docx";
import { insideOf, textOf } from "../../lib/pdf/inside";
import { drawPage, forget, pageSize, type Viewable } from "../../lib/pdf/view";
import { LANG } from "../../lib/i18n";
import { blobOf } from "./readings";

/** A finished PDF as pictures or as a Word file. It starts from the result, so what was covered is no longer there. */
let made = 0;
const viewable = (blob: Blob): Viewable => ({ id: `output${++made}`, blob });

export async function picturesOf(pdf: Blob, pages: number, { type, dpi }: { type: "jpeg" | "png"; dpi: number }, progress: (share: number) => void): Promise<Blob[]> {
  const file = viewable(pdf);
  const shots: Blob[] = [];
  try {
    for (let page = 0; page < pages; page++) {
      const { width, height } = await pageSize(file, page, 0);
      const canvas = await drawPage(file, page, 0, { width: (width * dpi) / 72, height: (height * dpi) / 72 });
      shots.push(await blobOf(canvas!, `image/${type}`, 0.92));
      progress((page + 1) / pages);
    }
    return shots;
  } finally {
    forget(file.id);
  }
}

export async function wordOf(pdf: Blob, pages: number, progress: (share: number) => void): Promise<Blob> {
  const file = viewable(pdf);
  try {
    const parts: PageParts[] = [];
    const shots: Shot[][] = [];
    const scans: boolean[] = [];
    for (let page = 0; page < pages; page++) {
      const { size, pieces } = await textOf(file, page);
      const { faces, pictures, rules } = await insideOf(file, page);
      const written = pieces.some((piece) => piece.text.trim());
      // Behind the text of a page, a picture as large as the page is its paper or its scan.
      const joined = joinPictures(pictures, size);
      const small = joined.filter((area) => !written || area.width * area.height < size.width * size.height * 0.7);
      const kept = joinRows(small, pieces);
      scans.push(written && small.length < joined.length);
      const own: Shot[] = [];
      // A page without words, like a drawing, goes whole.
      const whole = !written;
      const areas = whole ? [{ x: 0, y: 0, width: size.width, height: size.height }] : kept;
      if (areas.length) {
        const canvas = (await drawPage(file, page, 0, { width: (size.width * 200) / 72, height: (size.height * 200) / 72 }, undefined, written))!;
        const scale = canvas.width / size.width;
        for (const { x, y, width, height } of areas) {
          const cut = document.createElement("canvas");
          cut.width = Math.max(1, Math.round(width * scale));
          cut.height = Math.max(1, Math.round(height * scale));
          cut.getContext("2d")!.drawImage(canvas, -x * scale, -y * scale);
          const light = cut.width * cut.height < 300_000;
          own.push({ bytes: new Uint8Array(await (await blobOf(cut, light ? "image/png" : "image/jpeg", 0.88)).arrayBuffer()), type: light ? "png" : "jpeg" });
        }
        canvas.width = canvas.height = 0;
      }
      parts.push({ size, pieces, faces, pictures: areas, rules });
      shots.push(own);
      progress((page + 1) / pages);
    }
    const body = bodySize(parts);
    // Read letters never measure exactly the same: what is almost the size of the text has its size.
    parts.forEach((one, at) => {
      if (!scans[at]) return;
      one.pieces = one.pieces.map((piece) => {
        const line = one.pieces.filter((other) => Math.abs(other.y - piece.y) < piece.size * 0.4).map(({ size }) => size).sort((a, b) => a - b);
        const size = line[line.length >> 1];
        return { ...piece, size: Math.abs(size / body - 1) < 0.3 ? body : size };
      });
    });
    const { wordFile } = await import("../../lib/pdf/docx");
    const out: PageOut[] = parts.map((one, at) => ({ sheet: layPage(one, body), shots: shots[at] }));
    return new Blob([wordFile(out, LANG === "en" ? "en-US" : "es-MX") as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  } finally {
    forget(file.id);
  }
}
