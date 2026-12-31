import { fold, isBlank, isStyled, show, type Cell } from "./cell";
import { dayFirst, fix, keyOf, type Doubt, type Fixes, type Manner } from "./fix";
import { groupOf, kindOf, titleKey, toNumber, usesComma, type Kind } from "./kind";

/** One sheet of one file, as it was read. */
export interface Source {
  id: number;
  file: string;
  sheet: string;
  rows: Cell[][];
}
/** Everything the person decided. Small and plain, so it can be undone. */
export interface Recipe {
  /** Sheets in use, in order, with the row of their titles; -1 if they have none. */
  sources: { id: number; header: number }[];
  way: "stack" | "match";
  /** When matching: the column that both lists share and which rows stay. */
  match: { left: string; right: string; keep: "all" | "both" | "missing" };
  /** Say which file each row came from. */
  origin: boolean;
  fixes: Fixes;
  kinds: Record<string, Kind>;
  names: Record<string, string>;
  hidden: string[];
  order: string[];
  /** This column goes inside that one. */
  join: Record<string, string>;
  /** Columns, as «source:position», that must not share with others. */
  apart: string[];
  dupes: {
    on: boolean;
    /** Columns that must be equal; none means the whole row. */
    by: string[];
    keep: "merge" | "first" | "last";
    /** Also ask about names that look alike. */
    alike: boolean;
  };
  /** Pairs the person said are the same, or are not. */
  same: string[];
  different: string[];
  /** Rows that stay although they look repeated. */
  spared: number[];
  gone: number[];
  /** Cells written by hand, by «row|column». */
  edits: Record<string, string>;
  sort: { by: string; down: boolean } | null;
}
export const FRESH: Recipe = {
  sources: [],
  way: "stack",
  match: { left: "", right: "", keep: "all" },
  origin: false,
  fixes: { spaces: true, names: "title", phones: "spaced", country: "MX", emails: true, dates: "dmy", numbers: true, codes: true },
  kinds: {},
  names: {},
  hidden: [],
  order: [],
  join: {},
  apart: [],
  dupes: { on: true, by: [], keep: "merge", alike: false },
  same: [],
  different: [],
  spared: [],
  gone: [],
  edits: {},
  sort: null,
};

export interface Column {
  id: string;
  name: string;
  kind: Kind;
  /** Where it comes from: source, position and title. */
  from: { source: number; at: number; title: string }[];
}
export interface Row {
  /** The same while the files stay open. */
  id: number;
  /** As it was in the file, already in its new columns. */
  raw: Cell[];
  cells: Cell[];
  /** For each cell: 0 as it was, 1 fixed, 2 to be checked, 3 written by hand, 4 brought from a repeated row. */
  marks: Uint8Array;
}
export const ROWS = 2_097_152;
export const sourceOf = (row: number): number => Math.floor(row / ROWS);
export const lineOf = (row: number): number => (row % ROWS) + 1;
export const ORIGIN = "·origin";

/* ---------- columns ---------- */
const letters = (at: number): string => (at >= 26 ? letters(Math.floor(at / 26) - 1) : "") + String.fromCharCode(65 + (at % 26));
export interface Words {
  /** Name of a column without a title. */
  column: string;
  origin: string;
}
interface Titled {
  source: Source;
  header: number;
  titles: { at: number; title: string }[];
}
function titled(source: Source, header: number, words: Words): Titled {
  let width = 0;
  for (const row of source.rows) width = Math.max(width, row.length);
  const used = new Uint8Array(width);
  for (let line = Math.max(0, header + 1); line < source.rows.length; line++) {
    const row = source.rows[line];
    for (let at = 0; at < row.length; at++) if (!used[at] && !isBlank(row[at])) used[at] = 1;
  }
  const titles: Titled["titles"] = [];
  for (let at = 0; at < width; at++) {
    const title = header >= 0 ? show(source.rows[header]?.[at] ?? null).replace(/\s+/g, " ").trim() : "";
    // A column with neither a title nor data is only a gap.
    if (title || used[at]) titles.push({ at, title: title || `${words.column} ${letters(at)}` });
  }
  return { source, header, titles };
}
const sample = ({ source, header }: Titled, at: number): Cell[] => {
  const found: Cell[] = [];
  for (let line = header + 1; line < source.rows.length && found.length < 400; line++) {
    const cell = source.rows[line][at];
    if (!isBlank(cell)) found.push(cell);
  }
  return found;
};

interface Table {
  columns: Column[];
  rows: Row[];
  /** Values of the key that repeat in the second list, where only the first one can be used. */
  twice: number;
}
/** Under one another: columns with the same title, or one that means the same, become one. */
function stackColumns(lists: Titled[], recipe: Recipe): Column[] {
  const columns: Column[] = [];
  const free = new Set<string>();
  const add = (list: Titled, { at, title }: Titled["titles"][number], alone: boolean) => {
    const base = titleKey(title) || "·";
    let id = base;
    for (let copy = 2; columns.some((column) => column.id === id); copy++) id = `${base}#${copy}`;
    if (alone) free.add(id);
    columns.push({ id, name: title, kind: "text", from: [{ source: list.source.id, at, title }] });
  };
  for (const list of lists) {
    const taken = new Set<Column>();
    const left: Titled["titles"] = [];
    const give = (column: Column, { at, title }: Titled["titles"][number]) => {
      column.from.push({ source: list.source.id, at, title });
      taken.add(column);
    };
    const mine = columns.filter((column) => !free.has(column.id));
    for (const one of list.titles) {
      const key = titleKey(one.title);
      const same = !recipe.apart.includes(`${list.source.id}:${one.at}`) && mine.find((column) => !taken.has(column) && titleKey(column.from[0].title) === key);
      if (same) give(same, one);
      else left.push(one);
    }
    // «Tel.» and «Teléfono» are the same only when there is no doubt about which is which.
    for (const one of left) {
      const alone = recipe.apart.includes(`${list.source.id}:${one.at}`);
      const group = alone ? null : groupOf(one.title);
      const rivals = group ? left.filter((other) => groupOf(other.title) === group) : [];
      const options = group ? mine.filter((column) => !taken.has(column) && groupOf(column.from[0].title) === group) : [];
      if (options.length === 1 && rivals.length === 1) give(options[0], one);
      else add(list, one, alone);
    }
  }
  return columns;
}
/** Put a column inside another. The place it came from is kept, so it can be taken out again. */
function joinColumns(columns: Column[], join: Recipe["join"]): Column[] {
  const byId = new Map(columns.map((column) => [column.id, column]));
  const final = (id: string): string => {
    const seen = new Set<string>();
    while (join[id] && byId.has(join[id]) && !seen.has(id)) {
      seen.add(id);
      id = join[id];
    }
    return id;
  };
  const kept: Column[] = [];
  for (const column of columns) {
    const target = final(column.id);
    if (target === column.id) kept.push(column);
    else byId.get(target)!.from.push(...column.from);
  }
  return kept;
}
const together = (a: Cell, b: Cell): Cell => {
  if (isBlank(b)) return a;
  if (isBlank(a)) return b;
  const [one, two] = [show(a).trim(), show(b).trim()];
  return fold(one) === fold(two) ? a : `${one} ${two}`;
};

/** Columns of one list by itself, to choose what two lists share. */
export function columnsOf(source: Source, header: number, recipe: Recipe, words: Words): Column[] {
  const list = titled(source, header, words);
  return stackColumns([list], recipe).map((column) => ({ ...column, kind: recipe.kinds[column.id] ?? kindOf(column.name, sample(list, column.from[0].at)) }));
}
/** The two columns with the most values in common. */
export function guessMatch(sources: Source[], recipe: Recipe, words: Words): { left: string; right: string } {
  const [a, b] = recipe.sources.map(({ id, header }) => ({ source: sources.find((one) => one.id === id)!, header }));
  const values = ({ source, header }: typeof a, column: Column, kind: Kind) => {
    const found = new Set<string>();
    for (let line = header + 1; line < source.rows.length && found.size < 5000; line++) {
      const key = keyOf(source.rows[line][column.from[0].at] ?? null, kind, recipe.fixes.country);
      if (key) found.add(key);
    }
    return found;
  };
  let best = { left: "", right: "", score: 0 };
  const theirs = columnsOf(b.source, b.header, recipe, words);
  for (const left of columnsOf(a.source, a.header, recipe, words)) {
    const mine = values(a, left, left.kind);
    if (!mine.size) continue;
    for (const right of theirs) {
      const other = values(b, right, left.kind);
      let shared = 0;
      for (const key of other) if (mine.has(key)) shared++;
      // Something that does not repeat, such as an email, tells people apart; a city does not.
      const unique = mine.size / Math.max(1, Math.min(5000, a.source.rows.length - a.header - 1));
      const score = (shared / Math.max(1, Math.min(mine.size, other.size))) * unique + (titleKey(left.name) === titleKey(right.name) ? 0.05 : 0);
      if (score > best.score) best = { left: left.id, right: right.id, score };
    }
  }
  return { left: best.left || columnsOf(a.source, a.header, recipe, words)[0]?.id || "", right: best.right || theirs[0]?.id || "" };
}

function table(sources: Source[], recipe: Recipe, words: Words): Table {
  const lists = recipe.sources.flatMap(({ id, header }) => {
    const source = sources.find((one) => one.id === id);
    return source ? [titled(source, header, words)] : [];
  });
  const matching = recipe.way === "match" && lists.length >= 2;
  const rows: Row[] = [];
  let columns: Column[];
  let twice = 0;
  if (!matching) {
    columns = joinColumns(stackColumns(lists, recipe), recipe.join);
    for (const { source, header } of lists) {
      const places = columns.map((column) => column.from.filter((from) => from.source === source.id).map(({ at }) => at));
      const label = source.sheet && sources.filter(({ file }) => file === source.file).length > 1 ? `${source.file} · ${source.sheet}` : source.file;
      for (let line = header + 1; line < source.rows.length; line++) {
        const from = source.rows[line];
        if (from.every(isBlank)) continue;
        const raw = places.map((ats) => ats.reduce<Cell>((sum, at) => together(sum, from[at] ?? null), null));
        if (raw.every(isBlank)) continue;
        if (recipe.origin) raw.push(label);
        rows.push({ id: source.id * ROWS + line, raw, cells: raw, marks: new Uint8Array(raw.length) });
      }
    }
    if (recipe.origin) columns.push({ id: ORIGIN, name: words.origin, kind: "text", from: [] });
  } else {
    const [left, right] = lists;
    const sides = [left, right].map((list) => stackColumns([list], recipe));
    const [mine, theirs] = sides;
    const keyLeft = mine.find(({ id }) => id === recipe.match.left) ?? mine[0];
    const keyRight = theirs.find(({ id }) => id === recipe.match.right) ?? theirs[0];
    const extra = recipe.match.keep === "missing" ? [] : theirs.filter((column) => column !== keyRight);
    const file = right.source.file.replace(/\.[^.]+$/, "");
    columns = [
      ...mine,
      ...extra.map((column) => {
        const clash = mine.some(({ id }) => id === column.id);
        return { ...column, id: `${column.id}~2`, name: clash ? `${column.name} (${file})` : column.name };
      }),
    ];
    if (keyLeft && keyRight) {
      const kind = recipe.kinds[keyLeft.id] ?? kindOf(keyLeft.name, sample(left, keyLeft.from[0].at));
      const { country } = recipe.fixes;
      const index = new Map<string, Cell[]>();
      const again = new Set<string>();
      for (const row of right.source.rows.slice(right.header + 1)) {
        const key = keyOf(row[keyRight.from[0].at] ?? null, kind, country);
        if (!key) continue;
        if (index.has(key)) again.add(key);
        else index.set(key, row);
      }
      twice = again.size;
      left.source.rows.forEach((from, line) => {
        if (line <= left.header || from.every(isBlank)) return;
        const found = index.get(keyOf(from[keyLeft.from[0].at] ?? null, kind, country));
        if (recipe.match.keep === "both" ? !found : recipe.match.keep === "missing" ? !!found : false) return;
        const raw = [...mine.map((column) => from[column.from[0].at] ?? null), ...extra.map((column) => found?.[column.from[0].at] ?? null)];
        rows.push({ id: left.source.id * ROWS + line, raw, cells: raw, marks: new Uint8Array(raw.length) });
      });
    }
  }
  const order = arrange(columns, recipe);
  if (order.some((from, to) => from !== to)) {
    columns = order.map((at) => columns[at]);
    for (const row of rows) row.raw = order.map((from) => row.raw[from]);
  }
  columns.forEach((column, at) => {
    column.kind = column.id === ORIGIN ? "text" : (recipe.kinds[column.id] ?? kindOf(column.name, rows.length > 2000 ? spread(rows, at) : rows.map(({ raw }) => raw[at])));
  });
  return { columns, rows, twice };
}
/** Some of the rows, from the start to the end. */
const spread = (rows: Row[], at: number): Cell[] => {
  const found: Cell[] = [];
  const step = rows.length / 1500;
  for (let i = 0; i < rows.length; i += step) found.push(rows[Math.floor(i)].raw[at]);
  return found;
};

/* ---------- cleaning ---------- */
/** How many cells each kind of fix touched and how many need a look. */
export type Tally = Partial<Record<Kind, { fixed: number; doubt: number }>>;
const equal = (a: Cell, b: Cell) => a === b || (isStyled(a) && isStyled(b) && a.n === b.n && show(a) === show(b)) || (isBlank(a) && isBlank(b) && show(a) === show(b));
function clean({ columns, rows }: Table, recipe: Recipe): { tally: Tally; doubts: Map<string, Doubt> } {
  const tally: Tally = {};
  const doubts = new Map<string, Doubt>();
  for (const row of rows) {
    row.cells = [...row.raw];
    row.marks = new Uint8Array(columns.length);
  }
  columns.forEach(({ id, kind }, at) => {
    const all = kind === "date" || kind === "number" ? rows.map(({ raw }) => raw[at]) : [];
    const manner: Manner = { dayFirst: kind !== "date" || dayFirst(all), comma: kind === "number" && usesComma(all) };
    const count = (tally[kind] ??= { fixed: 0, doubt: 0 });
    for (const row of rows) {
      const raw = row.raw[at];
      if (raw === null) continue;
      const { cell, doubt } = fix(raw, kind, recipe.fixes, manner);
      row.cells[at] = cell;
      if (doubt) {
        row.marks[at] = 2;
        doubts.set(`${row.id}|${id}`, doubt);
        count.doubt++;
      } else if (!equal(raw, cell) && !(typeof raw === "number" && show(raw) === show(cell))) {
        row.marks[at] = 1;
        count.fixed++;
      }
    }
  });
  const places = new Map(columns.map(({ id }, at) => [id, at]));
  const byId = Object.keys(recipe.edits).length ? new Map(rows.map((row) => [row.id, row])) : null;
  for (const [key, text] of Object.entries(recipe.edits)) {
    const bar = key.indexOf("|");
    const row = byId!.get(Number(key.slice(0, bar)));
    const at = places.get(key.slice(bar + 1));
    if (!row || at === undefined) continue;
    // It is no longer an automatic fix, nor something to check.
    const count = tally[columns[at].kind];
    if (count && row.marks[at] === 1) count.fixed--;
    if (count && row.marks[at] === 2) count.doubt--;
    row.cells[at] = typed(text, columns[at].kind, row.raw[at], recipe.fixes);
    row.marks[at] = 3;
    doubts.delete(key);
  }
  return { tally, doubts };
}
/** What someone wrote by hand is respected; only numbers and dates become what they are. */
function typed(text: string, kind: Kind, raw: Cell, fixes: Fixes): Cell {
  if (!text.trim()) return null;
  if (kind === "date") return fix(text, kind, { ...fixes, dates: fixes.dates === "keep" ? "dmy" : fixes.dates }, { dayFirst: fixes.dates !== "mdy", comma: false }).cell;
  if (kind === "number" || typeof raw === "number") {
    const number = /^0\d/.test(text.trim()) ? null : toNumber(text);
    if (number !== null) return isStyled(raw) && typeof number === "number" ? { n: /%/.test(raw.f) ? number / 100 : number, f: raw.f } : number;
  }
  return text;
}

/* ---------- repeated rows ---------- */
export interface Pair {
  /** The two row ids, smallest first. */
  key: string;
  rows: [number, number];
}
export const pairOf = (a: number, b: number): string => (a < b ? `${a}-${b}` : `${b}-${a}`);

class Sets {
  private up = new Map<number, number>();
  root(id: number): number {
    let top = id;
    for (let next = this.up.get(top); next !== undefined; next = this.up.get(top)) top = next;
    // Shorten the way for the next one.
    for (let next = this.up.get(id); next !== undefined && next !== top; next = this.up.get(id)) {
      this.up.set(id, top);
      id = next;
    }
    return top;
  }
  join(a: number, b: number) {
    const [one, two] = [this.root(a), this.root(b)];
    if (one !== two) this.up.set(Math.max(one, two), Math.min(one, two));
  }
}
const rowKey = (row: Row, columns: Column[], by: number[], country: string): string => {
  if (!by.length) return columns.map(({ id }, at) => (id === ORIGIN ? "" : fold(show(row.cells[at])).trim())).join("\u0001");
  const keys = by.map((at) => keyOf(row.cells[at], columns[at].kind, country));
  // An empty phone is not the same phone.
  return keys.some((key) => !key) ? "" : keys.join("\u0001");
};

/** One letter wrong, missing, extra or swapped. Short words have to be equal. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  return a.slice(at + 1) === b.slice(at + 1) || a.slice(at + 1) === b.slice(at) || a.slice(at) === b.slice(at + 1) || (a[at] === b[at + 1] && a[at + 1] === b[at] && a.slice(at + 2) === b.slice(at + 2));
}
const LITTLE = /^(de|del|la|las|los|y|e|da|do|dos|van|von)$/;
export const nameWords = (text: string): string[] => fold(text).split(/[^\p{L}\p{N}]+/u).filter((word) => word && !LITTLE.test(word));
/** «Juan Perez» and «Juan Pérez García», in any order. At least two words must agree. */
export function alike(a: string[], b: string[]): boolean {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  if (few.length < 2) return false;
  const left = [...many];
  let whole = 0;
  for (const word of few) {
    let at = left.indexOf(word);
    if (at < 0) at = left.findIndex((other) => near(word, other));
    // An initial stands for a name.
    if (at < 0) at = left.findIndex((other) => (word.length === 1 || other.length === 1) && word[0] === other[0]);
    if (at < 0) return false;
    if (word.length > 1 && left[at].length > 1) whole++;
    left.splice(at, 1);
  }
  return whole >= 2;
}
const PAIRS = 300;
function lookAlikes(rows: Row[], names: number[], sets: Sets, recipe: Recipe, columns: Column[]): Pair[] {
  const known = new Set([...recipe.same, ...recipe.different]);
  // Twins of a repeated row bring nothing new, so one of each group is enough.
  const words = rows.filter(({ id }) => sets.root(id) === id).map((row) => ({ row, words: nameWords(names.map((at) => show(row.cells[at])).join(" ")) })).filter((one) => one.words.length > 1);
  const shelf = new Map<string, number[]>();
  words.forEach((one, at) => {
    // Two words that start the same are enough to meet, even with a wrong letter further on.
    const starts = [...new Set(one.words.filter((word) => word.length > 1).map((word) => word.slice(0, 3)))].sort().slice(0, 6);
    for (let i = 0; i < starts.length; i++)
      for (let j = i + 1; j < starts.length; j++) {
        const key = `${starts[i]} ${starts[j]}`;
        const list = shelf.get(key);
        if (list) list.push(at);
        else shelf.set(key, [at]);
      }
  });
  const found: (Pair & { score: number })[] = [];
  const seen = new Set<string>();
  const sure = columns.flatMap(({ kind }, at) => (kind === "phone" || kind === "email" || kind === "code" ? [at] : []));
  let work = 0;
  // Rare names first: they say more, and there are fewer to compare.
  for (const group of [...shelf.values()].filter((list) => list.length > 1).sort((a, b) => a.length - b.length)) {
    if ((work += (group.length * group.length) / 2) > 3_000_000 || found.length > 20_000) break;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const [a, b] = [words[group[i]], words[group[j]]];
        if (!alike(a.words, b.words)) continue;
        const key = pairOf(a.row.id, b.row.id);
        if (seen.has(key) || known.has(key) || sets.root(a.row.id) === sets.root(b.row.id)) continue;
        seen.add(key);
        let score = a.words.length === b.words.length ? 1 : 0;
        for (const at of sure) {
          const one = keyOf(a.row.cells[at], columns[at].kind, recipe.fixes.country);
          const two = keyOf(b.row.cells[at], columns[at].kind, recipe.fixes.country);
          if (one && two) score += one === two ? 4 : -2;
        }
        found.push({ key, rows: a.row.id < b.row.id ? [a.row.id, b.row.id] : [b.row.id, a.row.id], score });
      }
    }
  }
  return found.sort((a, b) => b.score - a.score || a.rows[0] - b.rows[0]).slice(0, PAIRS);
}

export interface Outcome {
  columns: Column[];
  /** Rows that stay, in their final order. */
  rows: Row[];
  /** Rows left out, by the one that stays. */
  repeats: Map<number, Row[]>;
  /** Rows that no longer appear because they repeat another. */
  removed: number;
  tally: Tally;
  doubts: Map<string, Doubt>;
  pairs: Pair[];
  /** For each column, how many rows would go if only it had to be equal. */
  chances: Record<string, number>;
  twice: number;
  /** All rows that came in. */
  total: number;
}

/** The slow part, which looking for repeated rows does not change. */
export interface Ready extends Table {
  key: string;
  total: number;
  tally: Tally;
  doubts: Map<string, Doubt>;
  chances: Outcome["chances"];
}
const keyFor = ({ sources, way, match, origin, fixes, kinds, order, join, apart, gone, edits }: Recipe) => JSON.stringify([sources, way, way === "match" && match, origin, fixes, kinds, order, join, apart, gone, edits]);
export function prepare(sources: Source[], recipe: Recipe, words: Words): Ready {
  const made = table(sources, recipe, words);
  const total = made.rows.length;
  const gone = new Set(recipe.gone);
  if (gone.size) made.rows = made.rows.filter(({ id }) => !gone.has(id));
  const { tally, doubts } = clean(made, recipe);
  const chances: Outcome["chances"] = {};
  made.columns.forEach(({ id, kind }, at) => {
    if (id === ORIGIN) return;
    const seen = new Set<string>();
    let again = 0;
    for (const { cells } of made.rows) {
      const key = keyOf(cells[at], kind, recipe.fixes.country);
      if (!key) continue;
      if (seen.has(key)) again++;
      else seen.add(key);
    }
    chances[id] = again;
  });
  return { ...made, key: keyFor(recipe), total, tally, doubts, chances };
}

/** Everything, from what was read to what will be saved. `ready` is reused while it still fits. */
export function run(sources: Source[], recipe: Recipe, words: Words, ready?: Ready | null): Outcome & { ready: Ready } {
  if (ready?.key !== keyFor(recipe)) ready = prepare(sources, recipe, words);
  const { columns, twice, total, tally, chances, rows: all } = ready!;
  const doubts = new Map(ready!.doubts);
  const { country } = recipe.fixes;

  let rows = all;
  const repeats = new Map<number, Row[]>();
  let removed = 0;
  let pairs: Pair[] = [];
  const { on, by, keep, alike: ask } = recipe.dupes;
  if (on) {
    const sets = new Sets();
    const spared = new Set(recipe.spared);
    const places = by.map((id) => columns.findIndex((column) => column.id === id)).filter((at) => at >= 0);
    const first = new Map<string, number>();
    // If every chosen column is gone, comparing whole rows would surprise.
    if (!by.length || places.length)
      for (const row of all) {
        if (spared.has(row.id)) continue;
        const key = rowKey(row, columns, places, country);
        if (!key) continue;
        const twin = first.get(key);
        if (twin === undefined) first.set(key, row.id);
        else sets.join(twin, row.id);
      }
    const here = recipe.same.length ? new Set(all.map(({ id }) => id)) : null;
    for (const key of recipe.same) {
      const [a, b] = key.split("-").map(Number);
      if (here!.has(a) && here!.has(b)) sets.join(a, b);
    }
    const names = columns.flatMap(({ kind }, at) => (kind === "name" ? [at] : []));
    if (ask && names.length) pairs = lookAlikes(all, names.length > 3 ? names.slice(0, 1) : names, sets, recipe, columns);
    const groups = new Map<number, Row[]>();
    for (const row of all) {
      const root = sets.root(row.id);
      const group = groups.get(root);
      if (group) group.push(row);
      else groups.set(root, [row]);
    }
    if (groups.size < all.length) {
      rows = [];
      for (const group of groups.values()) {
        if (group.length === 1) {
          rows.push(group[0]);
          continue;
        }
        const kept = keep === "last" ? group.at(-1)! : group[0];
        const others = group.filter((row) => row !== kept);
        const stays = keep === "merge" ? { ...kept, cells: [...kept.cells], marks: kept.marks.slice() } : kept;
        rows.push(stays);
        repeats.set(stays.id, others);
        removed += others.length;
        if (keep !== "merge") continue;
        for (let at = 0; at < columns.length; at++) {
          // What was written by hand stays, even if it was erased.
          if (stays.marks[at] === 3) continue;
          const doubtful = stays.marks[at] === 2;
          if (!isBlank(stays.cells[at]) && !doubtful && keyOf(stays.cells[at], columns[at].kind, country)) continue;
          const better = others.find((row) => !isBlank(row.cells[at]) && row.marks[at] !== 2 && keyOf(row.cells[at], columns[at].kind, country)) ?? (isBlank(stays.cells[at]) ? others.find((row) => !isBlank(row.cells[at])) : undefined);
          if (!better || show(better.cells[at]) === show(stays.cells[at])) continue;
          const [from, to] = [`${better.id}|${columns[at].id}`, `${stays.id}|${columns[at].id}`];
          stays.cells[at] = better.cells[at];
          stays.marks[at] = better.marks[at] === 2 ? 2 : 4;
          if (doubts.has(from)) doubts.set(to, doubts.get(from)!);
          else doubts.delete(to);
        }
      }
    }
  }
  if (recipe.sort) {
    const at = columns.findIndex(({ id }) => id === recipe.sort!.by);
    if (at >= 0) rows = sortRows(rows, at, recipe.sort.down);
  }
  return { columns: columns.map((column) => ({ ...column, name: recipe.names[column.id] ?? column.name })), rows, repeats, removed, tally, doubts, pairs, chances, twice, total, ready: ready! };
}
/** Positions of the columns in the order the person left them; new ones go where they were. */
function arrange(columns: Column[], { order }: Recipe): number[] {
  const place = (id: string, at: number) => {
    const found = order.indexOf(id);
    return found >= 0 ? found : order.length + at;
  };
  return columns.map((_, at) => at).sort((a, b) => (order.length ? place(columns[a].id, a) - place(columns[b].id, b) : a - b));
}
const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
function sortRows(rows: Row[], at: number, down: boolean): Row[] {
  const worth = (cell: Cell) => (typeof cell === "number" ? cell : isStyled(cell) ? cell.n : null);
  const way = down ? -1 : 1;
  return rows
    .map((row) => ({ row, n: worth(row.cells[at]), text: show(row.cells[at]) }))
    .sort((a, b) => {
      // Empty ones always go last.
      if (!a.text || !b.text) return Number(!a.text) - Number(!b.text);
      if (a.n !== null && b.n !== null) return (a.n - b.n) * way;
      if (a.n !== null || b.n !== null) return (a.n !== null ? -1 : 1) * way;
      return collator.compare(a.text, b.text) * way;
    })
    .map(({ row }) => row);
}
