import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { labelEnd, plainMargin, unlabel, type Block, type Notice } from "./blocks";
import { textOf, type Row } from "./diff";

/* ---------- XML, only what these files need ---------- */
const TAG = /<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>/g;
interface Tag {
  name: string;
  attrs: string;
  kind: "open" | "close" | "empty";
  start: number;
  end: number;
}
function* tags(xml: string): Generator<Tag> {
  for (const found of xml.matchAll(TAG)) {
    if (!found[2]) continue;
    yield { name: found[2], attrs: found[3], kind: found[1] ? "close" : found[4] ? "empty" : "open", start: found.index, end: found.index + found[0].length };
  }
}
const attr = (attrs: string, name: string): string | undefined => {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return found ? decode(found[1] ?? found[2]) : undefined;
};
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string): string =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : -1;
    return code >= 0 ? (code <= 0x10ffff ? String.fromCodePoint(code) : "") : (NAMED[name] ?? whole);
  });
const encode = (text: string): string =>
  // Characters that XML does not allow would leave a file that Word cannot open.
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* ---------- a Word file ---------- */
interface Piece {
  xml: string;
  text: string;
}
interface Run {
  start: number;
  end: number;
  open: string;
  style: string;
  pieces: Piece[];
  /** Place of its first letter in the paragraph. */
  at: number;
  length: number;
}
interface Para {
  start: number;
  end: number;
  /** Start and end of the table it is in, or its own. */
  outer: [number, number];
  props: [number, number] | null;
  text: string;
  runs: Run[];
  row: number;
  cell: number;
}
interface Part {
  path: string;
  xml: string;
  paras: Para[];
}
/** Where the text of a block lives inside the file. */
interface Home {
  part: number;
  paras: { para: Para; at: number; skip: number }[];
}
export interface WordFile {
  files: Record<string, Uint8Array>;
  parts: Part[];
  homes: Home[];
}

/** The document as if every tracked change had been accepted. */
function accepted(xml: string): { xml: string; tracked: boolean } {
  const plain = xml.replace(/<mc:Fallback\b(?:[^>]*[^/])?>[\s\S]*?<\/mc:Fallback>/g, "");
  const clean = plain
    .replace(/<w:(del|moveFrom)\b(?:[^>]*[^/])?>[\s\S]*?<\/w:\1>/g, "")
    .replace(/<w:(ins|del|moveTo|moveFrom)\b[^>]*\/>/g, "")
    .replace(/<\/?w:(?:ins|moveTo)\b[^>]*>/g, "");
  return { tracked: clean !== plain, xml: clean.replace(/<w:(\w+Change)\b(?:[^>]*[^/])?>[\s\S]*?<\/w:\1>/g, "") };
}

function readPart(path: string, xml: string): Part {
  const paras: Para[] = [];
  const open: { para: Para; run: Run | null; depth: number; child: number; text: string | null }[] = [];
  const tables: number[] = [];
  const inTable: Para[] = [];
  let depth = 0;
  let row = 0;
  let rows = 0;
  let cell = 0;
  const add = (piece: Piece) => {
    const now = open.at(-1)!;
    now.run!.pieces.push(piece);
    now.run!.length += piece.text.length;
    now.para.text += piece.text;
  };
  for (const { name, attrs, kind, start, end } of tags(xml)) {
    if (kind === "close") depth--;
    const now = open.at(-1);
    if (name === "w:tbl") {
      if (kind === "open") tables.push(start);
      if (kind === "close") {
        const from = tables.pop()!;
        if (!tables.length) {
          for (const para of inTable) para.outer = [from, end];
          inTable.length = 0;
        }
      }
    } else if (name === "w:tr" && tables.length === 1) {
      row = kind === "open" ? ++rows : 0;
      cell = 0;
    } else if (name === "w:tc" && tables.length === 1 && kind === "open") cell++;
    else if (name === "w:p") {
      if (kind === "open") {
        const para: Para = { start, end, outer: [start, end], props: null, text: "", runs: [], row, cell };
        paras.push(para);
        open.push({ para, run: null, depth, child: 0, text: null });
      } else if (kind === "close" && now) {
        open.pop();
        now.para.end = end;
        now.para.outer = [now.para.start, end];
        if (tables.length) inTable.push(now.para);
      }
    } else if (now) {
      const { para, run } = now;
      if (name === "w:pPr" && !run) {
        if (kind === "open" && !para.props) para.props = [start, 0];
        if (kind === "close" && para.props && !para.props[1]) para.props[1] = end;
        if (kind === "empty" && !para.props) para.props = [start, end];
      } else if (name === "w:r" && !run && kind === "open") {
        now.run = { start, end, open: xml.slice(start, end), style: "", pieces: [], at: para.text.length, length: 0 };
        now.depth = depth + 1;
      } else if (name === "w:r" && run && kind === "close" && depth === now.depth - 1) {
        run.end = end;
        para.runs.push(run);
        now.run = null;
      } else if (run && depth === now.depth) {
        // Direct children of the run, one by one.
        if (kind === "open") now.child = start;
        const from = kind === "close" ? now.child : start;
        if (kind !== "open") {
          const piece = xml.slice(from, end);
          if (name === "w:rPr") run.style = piece;
          else if (name === "w:t") add({ xml: piece, text: kind === "empty" ? "" : decode(piece.replace(/^<[^>]*>|<\/[^>]*>$/g, "")) });
          else if (name === "w:tab") add({ xml: piece, text: "\t" });
          else if (name === "w:cr" || (name === "w:br" && !/type\s*=\s*["'](?:page|column)/.test(attrs))) add({ xml: piece, text: "\n" });
          else if (name === "w:noBreakHyphen") add({ xml: piece, text: "-" });
          else if (name !== "w:lastRenderedPageBreak") add({ xml: piece, text: "" });
        }
      }
    }
    if (kind === "open") depth++;
  }
  return { path, xml, paras };
}

/* ---------- numbers that Word writes by itself ---------- */
interface Level {
  start: number;
  format: string;
  text: string;
}
interface Style {
  based?: string;
  num?: string;
  level?: number;
  title?: boolean;
}
const roman = (value: number): string => {
  let text = "";
  for (const [amount, sign] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const)
    for (; value >= amount; value -= amount) text += sign;
  return text;
};
function inFormat(value: number, format: string): string {
  if (/Letter$/.test(format)) {
    const letter = String.fromCharCode(97 + ((value - 1) % 26)).repeat(Math.ceil(value / 26));
    return format.startsWith("upper") ? letter.toUpperCase() : letter;
  }
  if (/Roman$/.test(format)) return format.startsWith("upper") ? roman(value).toUpperCase() : roman(value);
  if (format === "decimalZero") return String(value).padStart(2, "0");
  return format === "none" ? "" : String(value);
}
class Numbers {
  private levels = new Map<string, Map<number, Level>>();
  private nums = new Map<string, { list: string; levels: Map<number, Level> }>();
  private styles = new Map<string, Style>();
  private counts = new Map<string, number[]>();
  private seen = new Set<string>();

  constructor(numbering: string, styles: string) {
    let levels: Map<number, Level> | undefined;
    let list: Map<number, Level> | undefined;
    let at: number | undefined;
    let num = "";
    const level = (key: number) => {
      if (!levels!.has(key)) levels!.set(key, { start: 1, format: "decimal", text: "" });
      return levels!.get(key)!;
    };
    for (const { name, attrs, kind } of tags(numbering)) {
      if (kind === "close") {
        if (name === "w:lvl" || name === "w:lvlOverride") at = undefined;
        continue;
      }
      const value = attr(attrs, "w:val") ?? "";
      if (name === "w:abstractNum") this.levels.set(attr(attrs, "w:abstractNumId") ?? "", (levels = new Map()));
      else if (name === "w:num") {
        num = attr(attrs, "w:numId") ?? "";
        levels = new Map();
      } else if (name === "w:abstractNumId") {
        list = this.levels.get(value);
        // Overrides replace whole levels, so they start from the original.
        for (const [key, one] of list ?? []) levels?.set(key, { ...one });
        this.nums.set(num, { list: value, levels: levels! });
      } else if (!levels) continue;
      else if (name === "w:lvl" || name === "w:lvlOverride") at = Number(attr(attrs, "w:ilvl") ?? 0);
      else if (at === undefined) continue;
      else if (name === "w:start" || name === "w:startOverride") level(at).start = Number(value) || 0;
      else if (name === "w:numFmt") level(at).format = value;
      else if (name === "w:lvlText") level(at).text = value;
    }
    let style: Style | undefined;
    for (const { name, attrs, kind } of tags(styles)) {
      if (name === "w:style") {
        if (kind === "close") style = undefined;
        else this.styles.set(attr(attrs, "w:styleId") ?? "", (style = {}));
      }
      if (!style || kind === "close") continue;
      const value = attr(attrs, "w:val");
      if (name === "w:basedOn") style.based = value;
      if (name === "w:numId") style.num = value;
      if (name === "w:ilvl") style.level = Number(value);
      if (name === "w:name" && /^(heading \d|title)$/i.test(value ?? "")) style.title = true;
    }
  }
  private style<K extends keyof Style>(id: string | undefined, key: K): Style[K] {
    for (let turn = 0; id && turn < 20; turn++) {
      const one = this.styles.get(id);
      if (one?.[key] !== undefined) return one[key];
      id = one?.based;
    }
    return undefined;
  }
  /** Number of the next paragraph. They have to be asked in order. */
  next(props: string): { label: string; title: boolean } {
    const read = (name: string) => attr(new RegExp(`<w:${name}\\b([^>]*)>`).exec(props)?.[1] ?? "", "w:val");
    const id = read("pStyle");
    const title = !!this.style(id, "title");
    const num = read("numId") ?? this.style(id, "num");
    const found = num && num !== "0" ? this.nums.get(num) : undefined;
    if (!found) return { label: "", title };
    const at = Number(read("ilvl") ?? this.style(id, "level") ?? 0);
    const level = found.levels.get(at);
    if (!level) return { label: "", title };
    if (level.format === "bullet") return { label: "•", title };
    const counts = this.counts.get(found.list) ?? [];
    this.counts.set(found.list, counts);
    // A copy of a list that says where to start begins again.
    if (!this.seen.has(num!)) {
      this.seen.add(num!);
      if (level.start !== this.levels.get(found.list)?.get(at)?.start) counts[at] = level.start - 1;
    }
    counts[at] = (counts[at] ?? level.start - 1) + 1;
    counts.length = at + 1;
    const label = level.text.replace(/%(\d)/g, (_, place) => {
      const which = Number(place) - 1;
      const other = found.levels.get(which);
      return inFormat(counts[which] ?? other?.start ?? 1, other?.format ?? "decimal");
    });
    return { label: label.trim(), title };
  }
}

const read = (files: Record<string, Uint8Array>, path: string): string => {
  const bytes = files[path];
  if (!bytes) return "";
  const [one, two] = bytes;
  return one === 0xff && two === 0xfe ? new TextDecoder("utf-16le").decode(bytes) : one === 0xfe && two === 0xff ? new TextDecoder("utf-16be").decode(bytes) : strFromU8(bytes).replace(/^\ufeff/, "");
};

export function readWord(bytes: Uint8Array): { blocks: Block[]; notices: Notice[]; source: WordFile } {
  const files = unzipSync(bytes);
  const main = files["word/document.xml"] ? "word/document.xml" : Object.keys(files).find((path) => /^word\/document\d*\.xml$/.test(path));
  if (!main) throw new Error("not-word");
  const paths = Object.keys(files);
  const notices = new Set<Notice>();
  if (files["word/comments.xml"] && /<w:comment\b/.test(read(files, "word/comments.xml"))) notices.add("comments");
  const numbers = new Numbers(read(files, "word/numbering.xml"), read(files, "word/styles.xml"));
  const parts: Part[] = [];
  const blocks: Block[] = [];
  const homes: Home[] = [];
  const known = new Set<string>();
  const margins = paths.filter((path) => /^word\/(?:header|footer)\d*\.xml$/.test(path)).sort();
  for (const path of [main, ...paths.filter((one) => /^word\/(?:foot|end)notes\.xml$/.test(one)), ...margins]) {
    const { xml, tracked } = accepted(read(files, path));
    if (tracked) notices.add("tracked");
    const part = readPart(path, xml);
    const margin = margins.includes(path);
    parts.push(part);
    const put = (paras: Para[]) => {
      const { label, title } = margin ? { label: "", title: false } : numbers.next(paras[0].props ? xml.slice(...paras[0].props) : "");
      if (!paras.some((para) => para.text.trim())) return;
      const skip = label || margin || paras.length > 1 ? paras[0].text.length - paras[0].text.trimStart().length : labelEnd(paras[0].text);
      let text = "";
      const home: Home = { part: parts.length - 1, paras: [] };
      paras.forEach((para, at) => {
        const from = at ? 0 : skip;
        if (at) text += "\t";
        home.paras.push({ para, at: text.length, skip: from });
        text += para.text.slice(from);
      });
      text = text.trimEnd();
      if (margin) {
        // The page number and headers repeated in another section say nothing new.
        const plain = plainMargin(text);
        if (!plain || known.has(plain)) return;
        known.add(plain);
        if (plain !== text) home.paras = [];
        text = plain;
      }
      const typed = label || paras.length > 1 || margin ? "" : unlabel(paras[0].text).label;
      blocks.push({ text, label: label || typed, ...((label || typed) && { auto: !!label }), ...(title && { title }), ...(margin && { margin }) });
      homes.push(home);
    };
    for (let at = 0; at < part.paras.length; ) {
      const { row } = part.paras[at];
      let to = at + 1;
      while (row && part.paras[to]?.row === row) to++;
      const some = part.paras.slice(at, to);
      at = to;
      const cells = new Map<number, number>();
      for (const para of some) if (para.text.trim()) cells.set(para.cell, (cells.get(para.cell) ?? 0) + 1);
      // A row of a table reads as one line, unless it is only holding long text in place.
      const line = row && some.every((para) => para.text.length < 200) && [...cells.values()].every((count) => count === 1);
      if (line && cells.size > 1) put(some.filter((para) => para.text.trim()));
      else for (const para of some) put([para]);
    }
  }
  return { blocks, notices: [...notices], source: { files, parts, homes } };
}

/* ---------- saving the changes as tracked changes ---------- */
const TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>';
const RELS = (type: string, target: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`;
const SPACE = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const inside = (text: string, tag: "t" | "delText"): string =>
  text
    .split(/([\t\n])/)
    .map((bit) => (bit === "\t" ? "<w:tab/>" : bit === "\n" ? "<w:br/>" : bit && `<w:${tag} xml:space="preserve">${encode(bit)}</w:${tag}>`))
    .join("");

/** A plain Word file for a text that did not come from one. */
function plainWord(blocks: Block[]): WordFile {
  const body = blocks
    .map(({ text, label, title }) => `<w:p>${title ? '<w:pPr><w:keepNext/></w:pPr>' : ""}<w:r>${title ? "<w:rPr><w:b/></w:rPr>" : ""}${inside(label ? `${label} ${text}` : text, "t")}</w:r></w:p>`)
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${SPACE}><w:body>${body}<w:sectPr/></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${SPACE}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`;
  const part = readPart("word/document.xml", xml);
  return {
    files: { "[Content_Types].xml": strToU8(TYPES), "_rels/.rels": strToU8(RELS("officeDocument", "word/document.xml")), "word/_rels/document.xml.rels": strToU8(RELS("styles", "styles.xml")), "word/styles.xml": strToU8(styles), "word/document.xml": strToU8(xml) },
    parts: [part],
    homes: blocks.map(({ label }, at) => ({ part: 0, paras: [{ para: part.paras[at], at: 0, skip: label ? label.length + 1 : 0 }] })),
  };
}

/**
 * The new version with every difference as a tracked change: accepting them all
 * leaves the new text, and rejecting them all, the old one.
 */
export function trackedWord(a: Block[], b: Block[], rows: Row[], source: WordFile | null, date = new Date()): Uint8Array {
  const { files, parts, homes } = source ?? plainWord(b);
  const edits: { at: number; end: number; xml: string }[][] = parts.map(() => []);
  let ids = 900_000;
  const by = () => `w:id="${ids++}" w:author="Holi" w:date="${date.toISOString().slice(0, 19)}Z"`;
  const words = new Map<Para, { cuts: { from: number; to: number }[]; gone: { at: number; text: string }[] }>();
  const of = (para: Para) => {
    if (!words.has(para)) words.set(para, { cuts: [], gone: [] });
    return words.get(para)!;
  };

  /** A place in the text of a block, as a place in one of its paragraphs. */
  const locate = (home: Home, at: number) => {
    let found = home.paras[0];
    for (const one of home.paras) if (one.at <= at) found = one;
    return found && { para: found.para, at: Math.min(at - found.at, found.para.text.length - found.skip) + found.skip };
  };
  /** 7. and 12. belong to the same list; 7. and a) do not. */
  const shape = (label: string) => label.replace(/\d+/g, "1").replace(/\p{Lu}+/gu, "A").replace(/\p{Ll}+/gu, "a");
  /** Properties of a paragraph of the new file that would write this number by itself. */
  const listFor = (row: Row, index: number): string => {
    const { label, auto } = a[row.a[0]];
    if (!label || auto === false) return "";
    const fits = (at: number | undefined) => at !== undefined && b[at].auto === true && !!homes[at].paras[0]?.para.props && shape(b[at].label) === shape(label);
    let found = row.twin === undefined ? undefined : rows[row.twin].b[0];
    for (let far = 1; !fits(found) && far < rows.length; far++) found = [rows[index - far]?.b[0], rows[index + far]?.b[0]].find(fits);
    if (found === undefined || !fits(found)) return "";
    const home = homes[found];
    return parts[home.part].xml
      .slice(...home.paras[0].para.props!)
      .replace(/<w:(sectPr|rPr)\b(?:[^>]*[^/])?>[\s\S]*?<\/w:\1>|<w:(?:sectPr|rPr)\b[^>]*\/>/g, "")
      .replace(/^<w:pPr[^>]*?\/?>|<\/w:pPr>$/g, "");
  };
  rows.forEach((row, index) => {
    if (row.kind === "same" && !row.number) return;
    if (row.kind === "del") {
      // It goes before the next paragraph that is still there.
      const text = a[row.a[0]];
      const next = rows.slice(index + 1).find((one) => one.b.length && homes[one.b[0]].paras.length)?.b[0];
      const prev = rows.slice(0, index).reverse().find((one) => one.b.length && homes[one.b.at(-1)!].paras.length)?.b.at(-1);
      const near = prev !== undefined && (next === undefined || homes[prev].part !== homes[next].part) ? homes[prev] : next !== undefined ? homes[next] : undefined;
      const part = near?.part ?? 0;
      // A header that is gone does not belong in the middle of the text.
      if (text.margin && (!near || !/header|footer/.test(parts[part].path))) return;
      const place = near ? near.paras[0].para.outer[near === homes[next ?? -1] ? 0 : 1] : (/<w:body[^>]*>/.exec(parts[0].xml)?.index ?? 0) + (/<w:body[^>]*>/.exec(parts[0].xml)?.[0].length ?? 0);
      const style = [...(near?.paras[0].para.runs ?? [])].sort((one, two) => two.length - one.length)[0]?.style ?? "";
      const list = listFor(row, index);
      edits[part].push({ at: place, end: place, xml: `<w:p><w:pPr>${list}<w:rPr><w:del ${by()}/></w:rPr></w:pPr><w:del ${by()}><w:r>${style}${inside(text.label && !list ? `${text.label} ${text.text}` : text.text, "delText")}</w:r></w:del></w:p>` });
      return;
    }
    if (row.kind === "add") {
      const home = homes[row.b[0]];
      for (const { para } of home.paras) {
        of(para).cuts.push({ from: 0, to: para.text.length });
        const mark = `<w:ins ${by()}/>`;
        const props = para.props && parts[home.part].xml.slice(...para.props);
        const open = parts[home.part].xml.indexOf(">", para.start) + 1;
        // The mark of the paragraph goes first inside its own w:rPr, which is almost last in w:pPr.
        const own = props ? /<w:rPr\b[^>]*?(\/?)>/.exec(props) : null;
        if (!props) edits[home.part].push({ at: open, end: open, xml: `<w:pPr><w:rPr>${mark}</w:rPr></w:pPr>` });
        else if (/^<w:pPr[^>]*\/>$/.test(props)) edits[home.part].push({ at: para.props![0], end: para.props![1], xml: `<w:pPr><w:rPr>${mark}</w:rPr></w:pPr>` });
        else if (own) {
          const from = para.props![0] + own.index;
          edits[home.part].push({ at: from, end: from + own[0].length, xml: own[1] ? `<w:rPr>${mark}</w:rPr>` : `${own[0]}${mark}` });
        } else {
          const last = /<w:sectPr\b/.exec(props)?.index ?? props.length - "</w:pPr>".length;
          edits[home.part].push({ at: para.props![0] + last, end: para.props![0] + last, xml: `<w:rPr>${mark}</w:rPr>` });
        }
      }
      return;
    }
    const old = textOf(a, row.a);
    // Where each paragraph of the new side starts inside the joined text.
    const starts: number[] = [];
    row.b.reduce((sum, at) => (starts.push(sum), sum + b[at].text.length + 1), 0);
    const spot = (at: number) => {
      const which = starts.filter((start) => start <= at).length - 1;
      return locate(homes[row.b[which]], Math.min(at - starts[which], b[row.b[which]].text.length));
    };
    for (const { op, a: from, b: to } of row.spans) {
      if (op === "-") {
        const place = spot(to[0]);
        if (place) of(place.para).gone.push({ at: place.at, text: old.slice(...from) });
      }
      if (op === "+")
        row.b.forEach((at, which) => {
          const [first, last] = [Math.max(to[0], starts[which]), Math.min(to[1], starts[which] + b[at].text.length)];
          for (const { para, at: start, skip } of homes[at].paras) {
            const cut = { from: Math.max(0, first - starts[which] - start) + skip, to: Math.min(para.text.length, last - starts[which] - start + skip) };
            if (cut.to > cut.from) of(para).cuts.push(cut);
          }
        });
    }
    if (row.number) {
      const { para, skip } = homes[row.b[0]].paras[0] ?? {};
      if (para && skip && a[row.a[0]].label) {
        of(para).cuts.push({ from: 0, to: skip });
        of(para).gone.push({ at: 0, text: `${a[row.a[0]].label} ` });
      }
    }
  });

  parts.forEach((part, at) => {
    for (const para of part.paras) {
      const change = words.get(para);
      if (!change) continue;
      const lastRun = para.runs.filter((run) => run.length).at(-1);
      for (const run of para.runs) {
        const end = run.at + run.length;
        const mine = change.gone.filter((one) => run.length && one.at >= run.at && (one.at < end || run === lastRun));
        const cuts = change.cuts.filter((one) => one.from < end && one.to > run.at);
        if (!mine.length && !cuts.length) continue;
        const out: string[] = [];
        const wrap = (body: string, added: boolean) => {
          const whole = `${run.open}${run.style}${body}</w:r>`;
          out.push(added ? `<w:ins ${by()}>${whole}</w:ins>` : whole);
        };
        const drop = (place: number) => {
          for (const one of mine) if (one.at === place) out.push(`<w:del ${by()}>${run.open}${run.style}${inside(one.text, "delText")}</w:r></w:del>`);
        };
        let place = run.at;
        for (const piece of run.pieces) {
          if (!piece.text) {
            wrap(piece.xml, false);
            continue;
          }
          const stop = place + piece.text.length;
          const marks = [...cuts.flatMap((one) => [one.from, one.to]), ...mine.map((one) => one.at)].filter((one) => one > place && one < stop);
          const edges = [...new Set([place, ...marks, stop])].sort((one, two) => one - two);
          for (let n = 0; n + 1 < edges.length; n++) {
            const [from, to] = [edges[n], edges[n + 1]];
            drop(from);
            const text = piece.text.slice(from - place, to - place);
            wrap(edges.length === 2 ? piece.xml : inside(text, "t"), cuts.some((one) => one.from <= from && one.to >= to));
          }
          place = stop;
        }
        for (const one of mine) if (one.at >= end) drop(one.at);
        edits[at].push({ at: run.start, end: run.end, xml: out.join("") });
      }
    }
  });
  const made = { ...files };
  parts.forEach((part, at) => {
    if (!edits[at].length && source) {
      // Even without changes, what was accepted to compare is accepted in the file.
      made[part.path] = strToU8(part.xml);
      return;
    }
    let xml = "";
    let from = 0;
    for (const edit of edits[at].map((edit, order) => ({ ...edit, order })).sort((one, two) => one.at - two.at || one.order - two.order)) {
      xml += part.xml.slice(from, edit.at) + edit.xml;
      from = edit.end;
    }
    made[part.path] = strToU8((xml + part.xml.slice(from)).replace(/encoding=(["'])utf-16\1/i, 'encoding="UTF-8"'));
  });
  return zipSync(made, { level: 6 });
}

/* ---------- LibreOffice ---------- */
export function readOdt(bytes: Uint8Array): { blocks: Block[]; notices: Notice[] } {
  const files = unzipSync(bytes, { filter: ({ name }) => /^(content|styles)\.xml$/.test(name) });
  const xml = read(files, "content.xml");
  const tracked = /<text:tracked-changes\b(?:[^>]*[^/])?>/.test(xml);
  const clean = xml.replace(/<(text:tracked-changes|office:annotation)\b(?:[^>]*[^/])?>[\s\S]*?<\/\1>/g, "");
  const blocks: Block[] = [];
  let text: string | null = null;
  let last = 0;
  let title = false;
  let list = false;
  let row: string[] | null = null;
  const put = (part: string) => blocks.push({ ...(list && !unlabel(part).label ? { label: "•", text: part.trim() } : unlabel(part)), ...(title && { title }) });
  for (const { name, attrs, kind, start, end } of tags(clean)) {
    if (text !== null) text += decode(clean.slice(last, start)).replace(/\s+/g, " ");
    last = end;
    if (name === "text:p" || name === "text:h") {
      if (kind === "open") [text, title] = ["", name === "text:h"];
      if (kind === "close" && text !== null) {
        if (text.trim()) {
          if (row) row.push(text.trim());
          else put(text);
        }
        text = null;
        list = false;
      }
    } else if (name === "text:list-item" && kind === "open") list = true;
    else if (name === "table:table-row") {
      if (kind === "open") row = [];
      if (kind === "close" && row) {
        if (row.length && row.every((cell) => cell.length < 200)) blocks.push({ label: "", text: row.join("\t") });
        else row.forEach(put);
        row = null;
      }
    } else if (text !== null && kind !== "close") {
      if (name === "text:s") text += " ".repeat(Number(attr(attrs, "text:c") ?? 1));
      if (name === "text:tab") text += "\t";
      if (name === "text:line-break") text += "\n";
    }
  }
  const margins = new Set<string>();
  for (const [part] of read(files, "styles.xml").matchAll(/<style:(header|footer)(?:-first|-left)?>[\s\S]*?<\/style:\1(?:-first|-left)?>/g))
    for (const [, inner] of part.matchAll(/<text:p\b[^>]*[^/]>([\s\S]*?)<\/text:p>/g)) margins.add(plainMargin(decode(inner.replace(/<text:(tab|s)\b[^>]*>/g, " ").replace(/<[^>]*>/g, ""))));
  for (const text of margins) if (text) blocks.push({ label: "", text, margin: true });
  return { blocks, notices: tracked ? ["tracked"] : [] };
}
