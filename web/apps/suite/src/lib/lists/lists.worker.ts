import { t } from "../i18n";
import { fold, isBlank, show, type Cell } from "./cell";
import { keyOf, type Doubt } from "./fix";
import { titleKey, type Kind } from "./kind";
import { columnsOf, guessMatch, lineOf, run, sourceOf, type Recipe, type Row, type Source, type Tally } from "./plan";
import { findHeader, readCsv, readTables } from "./read";
import { canCard, pageOf, writeCards, writeCsv, writeXlsx } from "./write";

/** What the page knows of a sheet. The cells stay here. */
export interface Info {
  id: number;
  file: string;
  sheet: string;
  rows: number;
  header: number;
  hidden: boolean;
  /** All its titles, to know which sheets are alike. */
  titles: string;
}
export type View = "all" | "fixed" | "doubt" | "repeats";
export interface Shown {
  id: string;
  name: string;
  kind: Kind;
  /** Letters that fit without cutting. */
  wide: number;
  right: boolean;
  /** Rows that would go if only this column had to be equal. */
  chance: number;
  from: { key: string; file: string; title: string }[];
}
export interface Side {
  key: string;
  file: string;
  line: number;
  cells: string[];
}
export interface Summary {
  columns: Shown[];
  counts: Record<View, number>;
  total: number;
  removed: number;
  tally: Tally;
  pairs: { key: string; rows: [Side, Side]; equal: boolean[] }[];
  twice: number;
  cards: boolean;
  /** Columns of each list, when matching. */
  sides: [{ id: string; name: string }[], { id: string; name: string }[]] | null;
}
export interface Line {
  id: number;
  file: string;
  line: number;
  cells: string[];
  marks: number[];
  /** What it said before, where it changed. */
  before: (string | null)[];
  doubts: (Doubt | null)[];
  role: "" | "stays" | "out";
}
export type Out = "xlsx" | "csv" | "vcf";
export type Ask =
  | { kind: "open"; files: { name: string; blob: Blob }[] }
  | { kind: "paste"; text: string; name: string }
  | { kind: "close"; ids: number[] }
  | { kind: "guess"; recipe: Recipe }
  | { kind: "run"; recipe: Recipe }
  | { kind: "rows"; view: View; find: string; from: number; to: number }
  | { kind: "build"; out: Out; aside: boolean };
export interface Answers {
  open: { added: Info[]; failed: { name: string; why: string }[] };
  paste: { added: Info[]; failed: { name: string; why: string }[] };
  close: null;
  guess: { left: string; right: string };
  run: Summary;
  rows: { total: number; lines: Line[] };
  build: { blob: Blob; amount: number };
}

let sources: Source[] = [];
let next = 0;
let result: ReturnType<typeof run> | null = null;
let recipe: Recipe | null = null;
let shown: { key: string; list: { row: Row; role: Line["role"] }[] } | null = null;
const words = { column: t("Columna"), origin: t("Archivo de origen") };

function add(file: string, sheet: string, rows: Cell[][], hidden = false): Info {
  const source: Source = { id: next++, file, sheet, rows };
  sources.push(source);
  const header = findHeader(rows);
  return { id: source.id, file, sheet, hidden, header, titles: (rows[header] ?? [rows.length]).map((cell) => titleKey(show(cell ?? null))).join("|"), rows: rows.slice(header + 1).filter((row) => !row.every(isBlank)).length };
}
async function open(files: { name: string; blob: Blob }[]): Promise<Answers["open"]> {
  const added: Info[] = [];
  const failed: Answers["open"]["failed"] = [];
  for (const { name, blob } of files) {
    try {
      const sheets = await readTables(blob);
      if (!sheets.length) throw new Error("empty");
      for (const { name: sheet, rows, hidden } of sheets) added.push(add(name, sheet, rows, hidden));
    } catch (error) {
      console.warn(error);
      failed.push({ name, why: error instanceof Error ? error.message : "" });
    }
  }
  return { added, failed };
}

const fileOf = (id: number) => {
  const source = sources.find((one) => one.id === sourceOf(id));
  return source ? (source.sheet && sources.filter(({ file }) => file === source.file).length > 1 ? `${source.file} · ${source.sheet}` : source.file) : "";
};
const visible = (): number[] => result!.columns.flatMap(({ id }, at) => (recipe!.hidden.includes(id) ? [] : [at]));
const has = ({ marks }: Row, places: number[], test: (mark: number) => boolean) => places.some((at) => test(marks[at]));
const isFixed = (mark: number) => mark === 1 || mark > 2;

function summary(): Summary {
  const { columns, rows, repeats, removed, tally, pairs, chances, twice, total } = result!;
  const places = visible();
  const counts: Summary["counts"] = { all: rows.length, fixed: 0, doubt: 0, repeats: repeats.size + removed };
  for (const row of rows) {
    if (has(row, places, isFixed)) counts.fixed++;
    if (has(row, places, (mark) => mark === 2)) counts.doubt++;
  }
  const byId = new Map<number, Row>();
  if (pairs.length) {
    for (const row of rows) byId.set(row.id, row);
    for (const list of repeats.values()) for (const row of list) byId.set(row.id, row);
  }
  const some = rows.length > 400 ? rows.filter((_, at) => at % Math.ceil(rows.length / 400) === 0) : rows;
  const names = new Map(sources.map(({ id, file }) => [id, file]));
  const matching = recipe!.way === "match" && recipe!.sources.length >= 2;
  return {
    columns: places.map((at) => {
      const { id, name, kind, from } = columns[at];
      const lengths = some.map(({ cells }) => Math.max(...show(cells[at]).split("\n").map((text) => text.length))).sort((a, b) => a - b);
      return {
        id,
        name,
        kind,
        // A single endless note must not stretch the whole column.
        wide: lengths[Math.floor(lengths.length * 0.95)] ?? 0,
        right: kind === "number",
        chance: chances[id] ?? 0,
        from: from.map((one) => ({ key: `${one.source}:${one.at}`, file: names.get(one.source) ?? "", title: one.title })),
      };
    }),
    counts,
    total,
    removed,
    tally,
    pairs: pairs.map(({ key, rows: ids }) => {
      const [a, b] = ids.map((id) => byId.get(id)!);
      const side = (row: Row): Side => ({ key: String(row.id), file: fileOf(row.id), line: lineOf(row.id), cells: places.map((at) => show(row.cells[at])) });
      return { key, rows: [side(a), side(b)], equal: places.map((at) => keyOf(a.cells[at], columns[at].kind, recipe!.fixes.country) === keyOf(b.cells[at], columns[at].kind, recipe!.fixes.country)) };
    }),
    twice,
    cards: canCard(places.map((at) => columns[at])),
    sides: matching ? (recipe!.sources.slice(0, 2).map(({ id, header }) => columnsOf(sources.find((one) => one.id === id)!, header, recipe!, words).map(({ id, name }) => ({ id, name }))) as Summary["sides"]) : null,
  };
}

function lines(view: View, find: string, from: number, to: number): Answers["rows"] {
  if (!result) return { total: 0, lines: [] };
  const { columns, rows, repeats, doubts } = result;
  const places = visible();
  const key = `${view}|${find}`;
  if (shown?.key !== key) {
    let list: { row: Row; role: Line["role"] }[];
    if (view === "repeats") {
      list = [];
      for (const row of rows) {
        const others = repeats.get(row.id);
        if (others) list.push({ row, role: "stays" }, ...others.map((other) => ({ row: other, role: "out" as const })));
      }
    } else list = rows.filter((row) => view === "all" || has(row, places, view === "fixed" ? isFixed : (mark) => mark === 2)).map((row) => ({ row, role: "" }));
    const asked = fold(find).split(/\s+/).filter(Boolean);
    if (asked.length)
      list = list.filter(({ row }) => {
        const text = fold(places.map((at) => show(row.cells[at])).join("\n"));
        const tight = text.replace(/[ ().-]/g, "");
        return asked.every((word) => text.includes(word) || tight.includes(word));
      });
    shown = { key, list };
  }
  return {
    total: shown.list.length,
    lines: shown.list.slice(from, to).map(({ row, role }) => ({
      id: row.id,
      file: fileOf(row.id),
      line: lineOf(row.id),
      role,
      cells: places.map((at) => show(row.cells[at])),
      marks: places.map((at) => row.marks[at]),
      before: places.map((at) => (row.marks[at] ? show(row.raw[at]) : null)),
      doubts: places.map((at) => (row.marks[at] === 2 ? (doubts.get(`${row.id}|${columns[at].id}`) ?? null) : null)),
    })),
  };
}

function build(out: Out, aside: boolean): Answers["build"] {
  const { rows, repeats } = result!;
  const places = visible();
  const columns = places.map((at) => result!.columns[at]);
  const pick = (list: Row[]) => list.map(({ cells }) => places.map((at) => cells[at]));
  if (out === "vcf") {
    const { text, people } = writeCards(columns, rows.map((row) => ({ ...row, cells: places.map((at) => row.cells[at]) })), recipe!.fixes.country);
    return { blob: new Blob([text], { type: "text/vcard" }), amount: people };
  }
  if (out === "csv") return { blob: new Blob([writeCsv(columns, pick(rows))], { type: "text/csv" }), amount: rows.length };
  if (rows.length > 1_048_575) throw new Error("rows");
  const pages = [pageOf(t("Lista"), columns, pick(rows))];
  const left = rows.flatMap((row) => repeats.get(row.id) ?? []).slice(0, 1_048_575);
  // As they were in the file, so nothing is lost.
  if (aside && left.length) pages.push(pageOf(t("Repetidos"), [...columns, { name: t("Archivo de origen") }, { name: t("Renglón") }], left.map(({ id, raw }) => [...places.map((at) => raw[at]), fileOf(id), lineOf(id)])));
  return { blob: new Blob([writeXlsx(pages) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), amount: rows.length };
}

async function answer(ask: Ask): Promise<unknown> {
  switch (ask.kind) {
    case "open":
      return open(ask.files);
    case "paste": {
      const rows = readCsv(ask.text);
      return rows.length ? { added: [add(ask.name, "", rows)], failed: [] } : { added: [], failed: [{ name: ask.name, why: "empty" }] };
    }
    case "close":
      sources = sources.filter(({ id }) => !ask.ids.includes(id));
      return null;
    case "guess":
      return guessMatch(sources, ask.recipe, words);
    case "run":
      recipe = ask.recipe;
      result = run(sources, recipe, words, result?.ready);
      shown = null;
      return summary();
    case "rows":
      return lines(ask.view, ask.find, ask.from, ask.to);
    case "build":
      return build(ask.out, ask.aside);
  }
}
addEventListener("message", async ({ data }: MessageEvent<{ id: number; ask: Ask }>) => {
  try {
    postMessage({ id: data.id, answer: await answer(data.ask) });
  } catch (error) {
    console.error(error);
    postMessage({ id: data.id, failed: error instanceof Error ? error.message : "failed" });
  }
});
