import { strToU8, zipSync, type Zippable } from "fflate";
import type { Block, Cell, Para, Run, Sheet, Table } from "./word";

/** A Word file written by hand from pages already understood. */
export interface Shot {
  bytes: Uint8Array;
  type: "png" | "jpeg";
}
// Word rejects a file with control characters.
// eslint-disable-next-line no-control-regex
const safe = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/\p{Surrogate}/gu, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Word measures in twentieths of a point, and drawings in 12,700ths. */
const twips = (points: number) => Math.round(points * 20);
const units = (points: number) => Math.max(1, Math.round(points * 12_700));

function runOf({ text, bold, italic, font, size, raised }: Run): string {
  const look = `<w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${bold ? "<w:b/>" : ""}${italic ? "<w:i/>" : ""}<w:sz w:val="${Math.round(size * 2)}"/>${raised ? `<w:vertAlign w:val="${raised}"/>` : ""}</w:rPr>`;
  const words = text.split("\t").map((part) => (part ? `<w:t xml:space="preserve">${safe(part)}</w:t>` : "")).join("<w:tab/>");
  return `<w:r>${look}${words}</w:r>`;
}
interface Place {
  /** Starts a new page. */
  fresh?: boolean;
  /** Settings of the section that ends here. */
  section?: string;
}
function paraOf({ runs, align, indent, first, before, pitch, heading, stops }: Para, { fresh, section }: Place = {}): string {
  const tabs = stops?.filter((stop) => stop > 0).map((stop) => `<w:tab w:val="left" w:pos="${twips(stop)}"/>`).join("");
  const shift = first ? ` w:${first > 0 ? "firstLine" : "hanging"}="${twips(Math.abs(first))}"` : "";
  return `<w:p><w:pPr>${heading ? `<w:pStyle w:val="Heading${heading}"/>` : ""}${fresh ? "<w:pageBreakBefore/>" : ""}${tabs ? `<w:tabs>${tabs}</w:tabs>` : ""}<w:spacing w:before="${twips(before)}" w:after="0" w:line="${twips(pitch)}" w:lineRule="exact"/>${indent || shift ? `<w:ind w:left="${twips(indent)}"${shift}/>` : ""}${align === "left" ? "" : `<w:jc w:val="${align}"/>`}${section ?? ""}</w:pPr>${runs.map(runOf).join("")}</w:p>`;
}
const TINY: Para = { kind: "para", runs: [], align: "left", indent: 0, first: 0, before: 0, pitch: 1 };

function cellOf({ paras, span }: Cell, width: number): string {
  return `<w:tc><w:tcPr><w:tcW w:w="${twips(width)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""}</w:tcPr>${(paras.length ? paras : [{ ...TINY, pitch: 8 }]).map((para) => paraOf(para)).join("")}</w:tc>`;
}
function tableOf({ widths, rows, indent, ruled }: Table): string {
  const line = ruled ? 'w:val="single" w:sz="4" w:space="0" w:color="8C8996"' : 'w:val="nil"';
  const body = rows.map(({ cells, height }) => {
    let at = 0;
    const made = cells.map((cell) => {
      const width = widths.slice(at, (at += cell.span)).reduce((sum, one) => sum + one, 0);
      return cellOf(cell, width);
    });
    return `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${twips(height)}" w:hRule="atLeast"/></w:trPr>${made.join("")}</w:tr>`;
  });
  return `<w:tbl><w:tblPr><w:tblW w:w="${twips(widths.reduce((sum, one) => sum + one, 0))}" w:type="dxa"/><w:tblInd w:w="${twips(indent)}" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} ${line}/>`).join("")}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${ruled ? 60 : 0}" w:type="dxa"/><w:right w:w="${ruled ? 60 : 20}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${twips(width)}"/>`).join("")}</w:tblGrid>${body.join("")}</w:tbl>`;
}
const drawn = (id: number, width: number, height: number) =>
  `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${units(width)}" cy="${units(height)}"/><wp:docPr id="${id}" name="Imagen ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Imagen ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="shot${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${units(width)}" cy="${units(height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

const sectionOf = ({ size, margin: [top, right, bottom, left] }: Sheet) =>
  `<w:sectPr><w:pgSz w:w="${twips(size.width)}" w:h="${twips(size.height)}"${size.width > size.height ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${twips(top)}" w:right="${twips(right)}" w:bottom="${twips(bottom)}" w:left="${twips(left)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;

export interface PageOut {
  sheet: Sheet;
  shots: Shot[];
}
export function wordFile(pages: PageOut[], lang: string): Uint8Array {
  const open = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const main = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const kind = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pack = "http://schemas.openxmlformats.org/package/2006";
  const files: Zippable = {};
  const links: string[] = [];
  let shot = 0;
  const same = (a: Sheet, b: Sheet) => JSON.stringify([a.size, a.margin].flat(2).map(String)) === JSON.stringify([b.size, b.margin].flat(2).map(String));

  const bodies = pages.map(({ sheet, shots }, at) => {
    const next = pages[at + 1]?.sheet;
    // The settings of a section go in the last paragraph it has.
    const section = next && !same(sheet, next) ? sectionOf(sheet) : undefined;
    const fresh = at > 0 && same(pages[at - 1].sheet, sheet);
    let broken = !fresh;
    const place = (): Place => {
      const made = { fresh: !broken };
      broken = true;
      return made;
    };
    const parts = sheet.blocks.map((block: Block, index): string => {
      if (block.kind === "para") return paraOf(block, place());
      if (block.kind === "picture") {
        const id = ++shot;
        const { bytes, type } = shots[block.at];
        files[`word/media/shot${id}.${type}`] = [bytes, { level: 0 }];
        links.push(`<Relationship Id="shot${id}" Type="${kind}/image" Target="media/shot${id}.${type}"/>`);
        const { fresh } = place();
        return `<w:p><w:pPr>${fresh ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="${twips(block.before)}" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="${block.align}"/></w:pPr>${drawn(id, block.width, block.height)}</w:p>`;
      }
      // Two tables in a row would become one, and a table cannot carry a page break or its own space.
      const apart = block.before > 1 || !broken || sheet.blocks[index - 1]?.kind === "table";
      return (apart ? paraOf({ ...TINY, pitch: Math.max(1, block.before) }, place()) : "") + tableOf(block);
    });
    if (!parts.length) parts.push(paraOf({ ...TINY, pitch: 12 }, place()));
    if (section || sheet.blocks[sheet.blocks.length - 1]?.kind === "table") parts.push(paraOf(TINY, { section }));
    return parts.join("");
  });

  const style = (level: number) => `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:outlineLvl w:val="${level - 1}"/></w:pPr></w:style>`;
  const texts: Record<string, string> = {
    "[Content_Types].xml": `${open}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    "_rels/.rels": `${open}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${kind}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `${open}<Relationships xmlns="${pack}/relationships"><Relationship Id="styles" Type="${kind}/styles" Target="styles.xml"/>${links.join("")}</Relationships>`,
    "word/styles.xml": `${open}<w:styles xmlns:w="${main}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="${lang}"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style(1)}${style(2)}</w:styles>`,
    "word/document.xml": `${open}<w:document xmlns:w="${main}" xmlns:r="${kind}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${bodies.join("")}${sectionOf(pages[pages.length - 1].sheet)}</w:body></w:document>`,
  };
  for (const [name, text] of Object.entries(texts)) files[name] = strToU8(text);
  return zipSync(files);
}
