import type { Area, Face } from "./inside";
import type { Piece } from "./text";
import type { PageSize } from "./view";

/**
 * From letters placed on a page to paragraphs and tables that can be edited.
 * It follows the order in which the file draws its text, which almost always
 * is the order in which it is read, also when a page has columns.
 */
export interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
  font: string;
  /** Points. */
  size: number;
  /** Above or below the line, like a note's number. */
  raised?: "superscript" | "subscript";
}
export type Align = "left" | "center" | "right" | "both";
export interface Para {
  kind: "para";
  runs: Run[];
  align: Align;
  /** Points from the left margin: all the lines, and what the first one adds. */
  indent: number;
  first: number;
  /** Empty space above, and from one line to the next. */
  before: number;
  pitch: number;
  heading?: 1 | 2;
  /** Places where a tab leads, from the left margin. */
  stops?: number[];
}
export interface Cell {
  paras: Para[];
  span: number;
}
export interface Table {
  kind: "table";
  widths: number[];
  rows: { cells: Cell[]; height: number }[];
  indent: number;
  before: number;
  ruled: boolean;
}
export interface Shot {
  kind: "picture";
  /** Position in the list of pictures the page came with. */
  at: number;
  width: number;
  height: number;
  align: Align;
  before: number;
}
export type Block = Para | Table | Shot;
export interface Sheet {
  size: PageSize;
  /** Points: top, right, bottom and left. */
  margin: [number, number, number, number];
  blocks: Block[];
}
export interface PageParts {
  size: PageSize;
  pieces: Piece[];
  faces: Map<string, Face>;
  pictures: Area[];
  rules: Area[];
}

/* ---------- letters ---------- */
const KNOWN: [RegExp, string][] = [
  [/arial.?narrow/i, "Arial Narrow"], [/arial|helvetica|liberation.?sans|nimbus.?san/i, "Arial"], [/times|liberation.?serif|nimbus.?rom/i, "Times New Roman"],
  [/calibri|carlito/i, "Calibri"], [/cambria|caladea/i, "Cambria"], [/courier|liberation.?mono/i, "Courier New"], [/georgia/i, "Georgia"], [/verdana/i, "Verdana"],
  [/tahoma/i, "Tahoma"], [/trebuchet/i, "Trebuchet MS"], [/garamond/i, "Garamond"], [/century.?gothic/i, "Century Gothic"], [/segoe/i, "Segoe UI"], [/aptos/i, "Aptos"], [/consolas/i, "Consolas"],
];
function fontOf(name: string, family: string): string {
  const known = KNOWN.find(([pattern]) => pattern.test(name));
  if (known) return known[1];
  if (/mono/.test(family)) return "Courier New";
  return /serif/.test(family) && !/sans/.test(family) || /roman|serif|cm[rbt]|lmroman|minion|book/i.test(name) && !/sans/i.test(name) ? "Times New Roman" : "Arial";
}

/* ---------- lines ---------- */
interface Seg {
  runs: Run[];
  x0: number;
  x1: number;
  /** The foot of its letters. */
  y: number;
  size: number;
  /** Width of its first word, to know if it would have fitted in the line above. */
  lead: number;
  bullet?: number;
}
const textIn = (runs: Run[]) => runs.map(({ text }) => text).join("");
const BULLET = /^\s*(?:[•·▪▫◦‣●○■□➢✓–—*-]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)])\s*$/;
const LISTED = /^\s*(?:[•·▪▫◦‣●○■□➢✓]|\(?\d{1,3}[.)]\s|\(?[a-zA-Z]\)\s|[–—-]\s)/;

function push(seg: Seg, run: Run) {
  const last = seg.runs[seg.runs.length - 1];
  if (last && last.bold === run.bold && last.italic === run.italic && last.font === run.font && last.raised === run.raised && Math.abs(last.size - run.size) < 0.3) last.text += run.text;
  else seg.runs.push(run);
}
function linesOf({ pieces, faces }: PageParts): Seg[] {
  const segs: Seg[] = [];
  let seg: Seg | null = null;
  for (const piece of pieces) {
    if (!piece.text.trim()) continue;
    const face = faces.get(piece.font);
    const lead = piece.text.length - piece.text.trimStart().length;
    const step = piece.width / piece.text.length;
    const text = piece.text.trim().replace(/\s+/g, " ");
    const run: Run = { text, bold: face?.bold ?? false, italic: face?.italic ?? false, font: fontOf(face?.name ?? "", piece.family), size: Math.round(piece.size * 2) / 2 };
    const upright = Math.abs(piece.dy) < 0.1 && piece.dx > 0;
    const x0 = piece.x + (upright ? lead * step : 0);
    const x1 = upright ? piece.x + piece.width - (piece.text.length - piece.text.trimEnd().length) * step : x0 + piece.size;
    if (seg && upright) {
      const off = seg.y - piece.y;
      const gap = x0 - seg.x1;
      const small = piece.size < seg.size * 0.85 && Math.abs(off) < seg.size * 0.6 && Math.abs(off) > seg.size * 0.12;
      if ((Math.abs(off) < Math.min(piece.size, seg.size) * 0.3 || small) && gap > -piece.size * 0.6) {
        if (!seg.bullet && BULLET.test(textIn(seg.runs)) && gap > piece.size * 0.15 && gap < piece.size * 5) {
          push(seg, { ...seg.runs[seg.runs.length - 1], text: "\t" });
          seg.bullet = x0;
        } else if (gap >= piece.size * 1.6) {
          seg = null;
        } else if (gap > piece.size * 0.14 || lead > 0 && gap > -piece.size * 0.1) push(seg, { ...run, text: " " });
        if (seg) {
          push(seg, small ? { ...run, size: seg.size, raised: off > 0 ? "superscript" : "subscript" } : run);
          seg.x1 = Math.max(seg.x1, x1);
          if (!small) seg.size = Math.max(seg.size, piece.size);
          continue;
        }
      }
    }
    seg = { runs: [run], x0, x1, y: piece.y, size: piece.size, lead: 0 };
    segs.push(seg);
  }
  for (const one of segs) {
    const all = textIn(one.runs);
    one.lead = ((one.x1 - one.x0) * (all.split(/\s/)[0]?.length ?? 0)) / Math.max(1, all.length);
  }
  return segs;
}

/* ---------- cells: lines one under another ---------- */
interface Stack {
  segs: Seg[];
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}
const stackOf = (segs: Seg[]): Stack => ({
  segs, x0: Math.min(...segs.map((seg) => seg.x0)), x1: Math.max(...segs.map((seg) => seg.x1)),
  top: Math.min(...segs.map((seg) => seg.y - seg.size * 0.8)), bottom: Math.max(...segs.map((seg) => seg.y + seg.size * 0.2)),
});
function stacksOf(segs: Seg[]): Stack[] {
  const groups: Seg[][] = [];
  segs.forEach((seg) => {
    const group = groups[groups.length - 1];
    const above = group?.[group.length - 1];
    const down = above ? seg.y - above.y : 0;
    const beside = above && seg.x0 < Math.max(...group.map((one) => one.x1)) && seg.x1 > Math.min(...group.map((one) => one.x0));
    if (above && beside && down > Math.min(seg.size, above.size) * 0.5 && down < Math.max(seg.size, above.size) * 2.4) group.push(seg);
    else groups.push([seg]);
  });
  // The last line of a paragraph can be the first cell of a row.
  const split = groups.flatMap((group, at) => {
    const next = groups[at + 1]?.[0];
    const last = group[group.length - 1];
    const sameLine = next && next.x0 > last.x1 && Math.abs(next.y - last.y) < last.size * 0.3;
    return sameLine && group.length > 1 ? [group.slice(0, -1), [last]] : [group];
  });
  return split.map(stackOf);
}
const across = (a: { x0: number; x1: number }, b: { x0: number; x1: number }) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
function rowsOf(stacks: Stack[]): Stack[][] {
  const rows: Stack[][] = [];
  for (const stack of stacks) {
    const row = rows[rows.length - 1];
    const before = row?.[row.length - 1];
    if (before && stack.x0 >= before.x1 - 2 && Math.min(stack.bottom, before.bottom) - Math.max(stack.top, before.top) > 2) row.push(stack);
    else rows.push([stack]);
  }
  // Tables drawn column by column become rows again when their lines match.
  return rows.flatMap((row) => {
    const [first] = row;
    const lines = first.segs.length;
    const match = row.length > 1 && lines > 1 && row.every((stack) => stack.segs.length === lines && stack.segs.every((seg, at) => Math.abs(seg.y - first.segs[at].y) < seg.size * 0.3));
    return match && !isColumns(row) ? first.segs.map((_, at) => row.map((stack) => stackOf([stack.segs[at]]))) : [row];
  });
}
/** Text that runs down side by side, as in a magazine, and not a table. */
const isColumns = (row: Stack[]): boolean =>
  row.some((stack) => stack.segs.length > 5) && row.every((stack) => stack.segs.reduce((sum, seg) => sum + textIn(seg.runs).length, 0) / stack.segs.length > 24);

/* ---------- paragraphs ---------- */
const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
interface Frame {
  left: number;
  right: number;
}
function parasOf(stack: Stack, frame: Frame, body: number): { para: Para; top: number; foot: number }[] {
  const { segs } = stack;
  const pitch = middle(segs.slice(1).map((seg, at) => seg.y - segs[at].y));
  const groups: Seg[][] = [];
  segs.forEach((seg, at) => {
    const above = segs[at - 1];
    const starts =
      !above || LISTED.test(textIn(seg.runs)) || !!seg.bullet || Math.abs(seg.size - above.size) > seg.size * 0.1 ||
      seg.runs.every((run) => run.bold) !== above.runs.every((run) => run.bold) && (seg.x0 < above.x0 + 1 && above.x1 < stack.x1 - above.size) ||
      seg.y - above.y > pitch * 1.3 && segs.length > 2 || seg.y - above.y > seg.size * 1.9 ||
      // The next word would have fitted above: that line ended on purpose.
      above.x1 + seg.lead + seg.size * 0.4 < stack.x1 ||
      seg.x0 > stack.x0 + seg.size * 0.9 && above.x0 < stack.x0 + 2 && !above.bullet;
    if (starts) groups.push([seg]);
    else groups[groups.length - 1].push(seg);
  });
  return groups.map((group) => {
    const [head] = group;
    const tail = group[group.length - 1];
    const size = Math.max(...group.map((seg) => seg.size));
    const runs: Run[] = [];
    const add = (run: Run) => push({ runs } as Seg, { ...run });
    group.forEach((seg, at) => {
      const above = group[at - 1];
      if (above) {
        const last = runs[runs.length - 1];
        if (/\p{Ll}[-\u00ad]$/u.test(last.text) && /^\p{Ll}/u.test(seg.runs[0].text)) last.text = last.text.slice(0, -1);
        else if (!/\s$/.test(last.text)) add({ ...last, text: " " });
      }
      seg.runs.forEach(add);
    });
    const wide = frame.right - frame.left;
    const centered = group.every((seg) => Math.abs((seg.x0 + seg.x1) / 2 - (frame.left + frame.right) / 2) < Math.max(3, wide * 0.02) && seg.x0 > frame.left + Math.max(4, wide * 0.03));
    const toRight = group.every((seg) => Math.abs(seg.x1 - frame.right) < 3) && head.x0 > frame.left + wide * 0.25;
    const even = group.length > 2 && group.slice(0, -1).every((seg) => Math.abs(seg.x1 - group[0].x1) < 1.5) && Math.abs(head.x1 - frame.right) < size * 2;
    const align: Align = centered ? "center" : toRight ? "right" : even ? "both" : "left";
    const rest = head.bullet ?? (group.length > 1 ? Math.min(...group.slice(1).map((seg) => seg.x0)) : head.x0);
    const flush = (value: number) => (Math.abs(value) < 2 ? 0 : value);
    const free = align === "center" || align === "right";
    const own = group.length > 1 ? (tail.y - head.y) / (group.length - 1) : size * 1.2;
    const text = textIn(runs);
    const heading = size >= body * 1.22 && text.length < 120 && group.length < 3 && /\p{L}/u.test(text) ? (size >= body * 1.6 ? 1 : 2) : undefined;
    return {
      para: {
        kind: "para", runs, align, heading, pitch: Math.max(own, size * 0.9), before: 0,
        indent: free ? 0 : Math.max(0, flush(rest - frame.left)), first: free ? 0 : flush(head.x0 - rest),
        ...(head.bullet ? { stops: [head.bullet - frame.left] } : {}),
      },
      top: head.y, foot: tail.y,
    };
  });
}

/* ---------- tables ---------- */
interface Column {
  x0: number;
  x1: number;
}
function columnsOf(rows: Stack[][]): Column[] {
  const columns: Column[] = [];
  for (const cell of rows.flat().sort((a, b) => a.x1 - a.x0 - (b.x1 - b.x0))) {
    const under = columns.filter((column) => across(column, cell) > 1);
    if (!under.length) columns.push({ x0: cell.x0, x1: cell.x1 });
    else if (under.length === 1) {
      const [column] = under;
      const [x0, x1] = [Math.min(column.x0, cell.x0), Math.max(column.x1, cell.x1)];
      if (columns.every((other) => other === column || across(other, { x0, x1 }) <= 1)) [column.x0, column.x1] = [x0, x1];
    }
  }
  columns.sort((a, b) => a.x0 - b.x0);
  // A heading on the left and its amounts on the right are one column: no row has both.
  for (let at = 0; at + 1 < columns.length; ) {
    const [one, two] = [columns[at], columns[at + 1]];
    const both = rows.some((row) => row.some((cell) => across(one, cell) > 1) && row.some((cell) => across(two, cell) > 1));
    if (both || columns.length < 3) at++;
    else columns.splice(at, 2, { x0: one.x0, x1: two.x1 });
  }
  return columns;
}
function tableOf(rows: Stack[][], frame: Frame, rules: Area[], body: number): Table & { top: number; foot: number } {
  const columns = columnsOf(rows);
  const edges = [Math.max(0, columns[0].x0 - 3), ...columns.slice(1).map((column, at) => (columns[at].x1 + column.x0) / 2), Math.max(columns[columns.length - 1].x1 + 4, Math.min(frame.right, columns[columns.length - 1].x1 + 40))];
  const tops = rows.map((row) => Math.min(...row.map((cell) => cell.top)));
  const foot = Math.max(...rows[rows.length - 1].map((cell) => cell.bottom));
  // Words lined up by their right side, as amounts are.
  const toRight = columns.map((column) => {
    const cells = rows.slice(1).flatMap((row) => row.filter((cell) => across(column, cell) > 1 && cell.segs.length === 1));
    return cells.length > 1 && cells.every((cell) => Math.abs(cell.x1 - cells[0].x1) < 1.5) && cells.some((cell) => Math.abs(cell.x0 - cells[0].x0) > 2);
  });
  const made = rows.map((row, line) => {
    const cells: Cell[] = [];
    let at = 0;
    for (const stack of row) {
      let from = columns.findIndex((column) => across(column, stack) > 1);
      if (from < at) from = Math.min(at, columns.length - 1);
      let to = from;
      while (to + 1 < columns.length && across(columns[to + 1], stack) > 1) to++;
      if (at > from) {
        // Two pieces in one place: the second goes in the same cell.
        cells[cells.length - 1].paras.push(...parasOf(stack, { left: stack.x0, right: stack.x1 }, Infinity).map(({ para }) => para));
        continue;
      }
      while (at < from) {
        cells.push({ paras: [], span: 1 });
        at++;
      }
      const right = to === from && toRight[from];
      const paras = parasOf(stack, { left: stack.x0, right: stack.x1 }, Infinity).map(({ para }): Para => ({ ...para, align: right ? "right" : para.align === "both" ? "both" : "left" }));
      if (to > from && Math.abs((stack.x0 + stack.x1) / 2 - (edges[from] + edges[to + 1]) / 2) < 8) for (const para of paras) para.align = "center";
      cells.push({ paras, span: to - from + 1 });
      at = to + 1;
    }
    while (at++ < columns.length) cells.push({ paras: [], span: 1 });
    const own = (tops[line + 1] ?? foot) - tops[line];
    return { cells, height: Math.max(0, tops[line + 1] === undefined && line ? Math.max(own, Math.min(tops[line] - tops[line - 1], own * 2)) : own) };
  });
  const [left, right] = [edges[0], edges[edges.length - 1]];
  const levels = new Set(rules.filter((rule) => rule.y > tops[0] - 14 && rule.y < foot + 14 && rule.x < right && rule.x + rule.width > left).map((rule) => Math.round(rule.y / 3)));
  return {
    kind: "table", widths: edges.slice(1).map((edge, at) => edge - edges[at]), rows: made, indent: Math.max(0, left - frame.left), before: 0,
    ruled: levels.size > 2, top: tops[0], foot,
  };
}
/** A single line with wide gaps keeps them with tabs. */
function tabbed(row: Stack[], frame: Frame): { para: Para; top: number; foot: number } {
  const segs = row.flatMap((stack) => stack.segs);
  const runs: Run[] = [];
  segs.forEach((seg, at) => {
    if (at) push({ runs } as Seg, { ...seg.runs[0], text: "\t" });
    seg.runs.forEach((run) => push({ runs } as Seg, { ...run }));
  });
  const [head] = segs;
  return {
    para: { kind: "para", runs, align: "left", indent: Math.max(0, head.x0 - frame.left), first: 0, before: 0, pitch: Math.max(...segs.map((seg) => seg.size)) * 1.2, stops: segs.slice(1).map((seg) => seg.x0 - frame.left) },
    top: head.y, foot: head.y,
  };
}

/** About how much of the page something takes. */
function tallness(block: Block, frame: Frame): number {
  if (block.kind === "picture") return block.height + 3;
  if (block.kind === "table") return block.rows.reduce((sum, row) => sum + row.height, 0) + 2;
  const { runs, pitch, indent } = block;
  const letters = runs.reduce((sum, run) => sum + run.text.length * run.size * 0.5, 0);
  return pitch * Math.max(1, Math.ceil(letters / Math.max(40, frame.right - frame.left - indent)));
}

/** Join pictures that touch: some programs cut one into strips. */
export function joinPictures(pictures: Area[], page: PageSize): Area[] {
  const kept: Area[] = [];
  for (const raw of pictures.slice(0, 2000)) {
    const [x, y] = [Math.max(0, raw.x), Math.max(0, raw.y)];
    let one: Area = { x, y, width: Math.min(page.width, raw.x + raw.width) - x, height: Math.min(page.height, raw.y + raw.height) - y };
    if (one.width < 1 || one.height < 1) continue;
    for (let at = 0; at < kept.length; at++) {
      const other = kept[at];
      const [dx, dy] = [Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x), Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y)];
      if (dx < -0.7 || dy < -0.7 || dx < 0.7 && dy < 0.7) continue;
      const [left, top] = [Math.min(one.x, other.x), Math.min(one.y, other.y)];
      one = { x: left, y: top, width: Math.max(one.x + one.width, other.x + other.width) - left, height: Math.max(one.y + one.height, other.y + other.height) - top };
      kept.splice(at, 1);
      at = -1;
    }
    kept.push(one);
  }
  return kept.filter(({ width, height }) => width > 8 && height > 8).slice(0, 60);
}
/** Pictures side by side are one, unless there is text between them. */
export function joinRows(pictures: Area[], pieces: Piece[]): Area[] {
  const kept: Area[] = [];
  for (let one of pictures) {
    for (let at = 0; at < kept.length; at++) {
      const other = kept[at];
      const shared = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
      if (shared < Math.min(one.height, other.height) * 0.5) continue;
      const [x, y] = [Math.min(one.x, other.x), Math.min(one.y, other.y)];
      const both = { x, y, width: Math.max(one.x + one.width, other.x + other.width) - x, height: Math.max(one.y + one.height, other.y + other.height) - y };
      const holds = (area: Area, piece: Piece) => piece.x + piece.width / 2 > area.x && piece.x + piece.width / 2 < area.x + area.width && piece.y > area.y && piece.y - piece.size / 2 < area.y + area.height;
      const [a, b] = [one, other];
      if (pieces.some((piece) => piece.text.trim() && holds(both, piece) && !holds(a, piece) && !holds(b, piece))) continue;
      one = both;
      kept.splice(at, 1);
      at = -1;
    }
    kept.push(one);
  }
  return kept;
}

/** Size of the letters most of the text has. */
export function bodySize(pages: PageParts[]): number {
  const sizes = new Map<number, number>();
  for (const { pieces } of pages) for (const { size, text } of pieces) sizes.set(Math.round(size * 2) / 2, (sizes.get(Math.round(size * 2) / 2) ?? 0) + text.length);
  return [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
}

/** `pictures` must come already joined, without the ones that only are a background. */
export function layPage(parts: PageParts, body: number): Sheet {
  const { size, pictures, rules } = parts;
  const segs = linesOf(parts);
  const placedAt = (area: Area, frame: Frame): Align => {
    const mid = area.x + area.width / 2;
    if (Math.abs(mid - (frame.left + frame.right) / 2) < 12) return "center";
    return mid > (frame.left + frame.right) / 2 && area.x + area.width > frame.right - 12 ? "right" : "left";
  };
  if (!segs.length) {
    const edge = pictures.some((area) => area.width > size.width * 0.85) ? 0 : 36;
    const blocks: Block[] = [...pictures.entries()].sort((a, b) => a[1].y - b[1].y).map(([at, { width, height }]) => {
      const scale = Math.min(1, (size.width - edge * 2) / width, (size.height - edge * 2 - 2) / height);
      return { kind: "picture", at, width: width * scale, height: height * scale, align: "center", before: 0 };
    });
    return { size, margin: [edge, edge, edge, edge], blocks };
  }
  const frame: Frame = { left: Math.max(18, Math.min(...segs.map((seg) => seg.x0))), right: Math.min(size.width - 18, Math.max(...segs.map((seg) => seg.x1))) };
  const rows = rowsOf(stacksOf(segs));
  const found: { block: Para | Table; top: number; foot: number; height: number }[] = [];
  const say = ({ para, top, foot }: { para: Para; top: number; foot: number }) => found.push({ block: para, top, foot, height: para.pitch });
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at];
    if (row.length === 1 || isColumns(row)) {
      for (const stack of row) parasOf(stack, row.length === 1 ? frame : { left: stack.x0, right: stack.x1 }, body).forEach(say);
      continue;
    }
    const table = [row];
    const edges = { x0: row[0].x0, x1: row[row.length - 1].x1 };
    const near = (one: Stack[]) => one[0].top - Math.max(...table[table.length - 1].map((cell) => cell.bottom)) < one[0].segs[0].size * 2.2 && one[0].top > table[table.length - 1][0].top;
    while (rows[at + 1] && near(rows[at + 1])) {
      const next = rows[at + 1];
      // A row with a single cell belongs only if the table goes on after it.
      const lone = next.length === 1 && !(next[0].x1 - next[0].x0 < (edges.x1 - edges.x0) * 0.6 && rows[at + 2]?.length > 1);
      if (lone || isColumns(next)) break;
      table.push(next);
      edges.x0 = Math.min(edges.x0, next[0].x0);
      edges.x1 = Math.max(edges.x1, next[next.length - 1].x1);
      at++;
    }
    if (table.length === 1 && row.every((stack) => stack.segs.length === 1)) {
      say(tabbed(row, frame));
      continue;
    }
    const { top, foot, ...made } = tableOf(table, frame, rules, body);
    found.push({ block: made, top, foot, height: 0 });
  }

  const margin = Math.max(18, Math.min(72, Math.min(...found.map(({ block, top, height }) => (block.kind === "table" ? top : top - height)), ...pictures.map(({ y }) => y))));
  // Pictures go before the first text that starts below them.
  const blocks: Block[] = [];
  const waiting = [...pictures.entries()].sort((a, b) => a[1].y - b[1].y);
  let foot = margin;
  const show = ([at, area]: [number, Area]) => {
    const scale = Math.min(1, (frame.right - frame.left) / area.width, (size.height - margin * 2) / area.height);
    blocks.push({ kind: "picture", at, width: area.width * scale, height: area.height * scale, align: placedAt(area, frame), before: Math.max(0, Math.min(200, area.y - foot)) });
    foot = Math.max(foot, area.y + area.height * scale);
  };
  for (const { block, top, foot: end, height } of found) {
    while (waiting.length && waiting[0][1].y + waiting[0][1].height * 0.5 < top) show(waiting.shift()!);
    const above = block.kind === "table" ? top : top - height * 0.78;
    block.before = Math.max(0, Math.min(size.height, above - foot));
    blocks.push(block);
    foot = end + (block.kind === "table" ? 2 : height * 0.22);
  }
  waiting.forEach(show);
  // The foot of a full page would fall to the next one with the smallest difference, so the widest gaps give way.
  const tall = blocks.reduce((sum, block) => sum + block.before + tallness(block, frame), margin);
  let over = Math.min(tall - (size.height - 18 - 22), blocks.reduce((sum, { before }) => sum + before, 0));
  while (over > 0.5) {
    const most = Math.max(...blocks.map(({ before }) => before));
    const wide = blocks.filter(({ before }) => before > most - 0.5);
    const next = Math.max(0, ...blocks.map(({ before }) => before).filter((before) => before <= most - 0.5));
    const cut = Math.min(over / wide.length, most - next);
    if (cut <= 0) break;
    for (const block of wide) block.before = Math.max(0, block.before - cut);
    over -= cut * wide.length;
  }
  // A little room, because the same letters never measure exactly the same.
  return { size, margin: [margin, Math.max(12, size.width - frame.right - 6), 18, frame.left], blocks };
}
