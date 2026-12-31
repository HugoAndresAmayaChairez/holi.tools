import type { Block } from "./blocks";

export interface Rules {
  /** Treat "PAGO" and "pago" as the same. */
  noCase?: boolean;
  /** Leave commas, periods and quotes out. */
  noMarks?: boolean;
  /** Leave accents out, which a scan often loses. */
  noAccents?: boolean;
}
/** A stretch of the row: the same in both, only in the old one or only in the new one. */
export interface Span {
  op: "=" | "-" | "+";
  /** Places in the old and the new text of the row. An empty one says where it would go. */
  a: [number, number];
  b: [number, number];
}
export type RowKind = "same" | "edit" | "del" | "add";
export interface Row {
  kind: RowKind;
  /** Paragraphs of each side; more than one if it was split or joined. */
  a: number[];
  b: number[];
  spans: Span[];
  /** The other half of something that changed place. */
  twin?: number;
  /** Only the number of the paragraph changed. */
  number?: boolean;
}

/* ---------- words ---------- */
interface Token {
  key: string;
  from: number;
  to: number;
  weight: number;
}
/** Amounts and dates stay whole: 1,500.00 is one word, and so are 12/05/2026 and 10%. */
const TOKEN = /(?:[$€£]\s?)?\d+(?:[.,:/'’-]\d+)*(?:\s?%)?|[\p{L}\p{M}\p{N}_]+(?:['’][\p{L}\p{M}]+)*|[^\s\p{L}\p{N}]/gu;
const SAME: Record<string, string> = { "“": '"', "”": '"', "«": '"', "»": '"', "„": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "‑": "-", "−": "-", "…": "..." };
/** Marks that nobody sees: soft hyphens and joiners. */
const GHOST = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;

export function tokens(text: string, rules: Rules = {}): Token[] {
  const out: Token[] = [];
  for (const found of text.matchAll(TOKEN)) {
    let key = found[0].normalize("NFKC").replace(GHOST, "").replace(/\s/g, "");
    if (!key) continue;
    key = SAME[key] ?? key.replace(/’/g, "'");
    const word = /[\p{L}\p{N}]/u.test(key);
    if (!word && rules.noMarks && !/[$€£%]/.test(key)) continue;
    if (rules.noAccents) key = key.normalize("NFD").replace(/\p{M}/gu, "");
    if (rules.noCase) key = key.toLowerCase();
    out.push({ key, from: found.index, to: found.index + found[0].length, weight: !word ? 0.1 : key.length < 4 && !/\d/.test(key) ? 0.25 : 1 });
  }
  return out;
}

type Move = [op: "=" | "-" | "+", count: number];

/** Shortest list of changes between two sequences (Myers). Gives up on texts with nothing in common. */
export function shortest(a: ArrayLike<string | number>, b: ArrayLike<string | number>): Move[] {
  let start = 0;
  let endA = a.length;
  let endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  const middle: Move[] = [];
  const push = (list: Move[], op: Move[0], count: number) => {
    if (!count) return;
    const last = list.at(-1);
    if (last?.[0] === op) last[1] += count;
    else list.push([op, count]);
  };
  if (!n || !m) {
    push(middle, "-", n);
    push(middle, "+", m);
  } else {
    // Beyond this the two are different texts and the trace would fill the memory.
    const most = Math.min(n + m, 3000);
    const size = 2 * most + 3;
    const zero = most + 1;
    const reach = new Int32Array(size);
    const trace: Int32Array[] = [];
    let found = -1;
    for (let d = 0; d <= most && found < 0; d++) {
      trace.push(reach.slice(zero - d - 1, zero + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && reach[zero + k - 1] < reach[zero + k + 1]) ? reach[zero + k + 1] : reach[zero + k - 1] + 1;
        while (x < n && x - k < m && a[start + x] === b[start + x - k]) x++;
        reach[zero + k] = x;
        if (x >= n && x - k >= m) {
          found = d;
          break;
        }
      }
    }
    if (found < 0) {
      push(middle, "-", n);
      push(middle, "+", m);
    } else {
      const back: Move[] = [];
      let x = n;
      let y = m;
      for (let d = found; d > 0; d--) {
        const old = trace[d];
        const at = (k: number) => old[k + d + 1];
        const k = x - y;
        const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
        const x0 = down ? at(k + 1) : at(k - 1);
        const y0 = x0 - (down ? k + 1 : k - 1);
        const x1 = down ? x0 : x0 + 1;
        push(back, "=", x - x1);
        push(back, down ? "+" : "-", 1);
        x = x0;
        y = y0;
      }
      push(back, "=", x);
      for (const [op, count] of back.reverse()) push(middle, op, count);
    }
  }
  const out: Move[] = [];
  push(out, "=", start);
  for (const [op, count] of middle) push(out, op, count);
  push(out, "=", a.length - endA);
  return out;
}

interface Group {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}
/** Changes between two lists of words, joined where a person would read them as one. */
function groups(a: Token[], b: Token[]): Group[] {
  const list: Group[] = [];
  let x = 0;
  let y = 0;
  let open: Group | null = null;
  for (const [op, count] of shortest(a.map((one) => one.key), b.map((one) => one.key))) {
    if (op === "=") {
      x += count;
      y += count;
      open = null;
      continue;
    }
    if (!open) list.push((open = { a0: x, a1: x, b0: y, b1: y }));
    if (op === "-") open.a1 = x += count;
    else open.b1 = y += count;
  }
  const size = (from: number, to: number, side: Token[]) => side.slice(from, to).reduce((sum, one) => sum + one.weight, 0);
  // "de la" left alone between two rewritten stretches only makes them harder to read.
  for (let again = true; again; ) {
    again = false;
    for (let at = 1; at < list.length; at++) {
      const [one, two] = [list[at - 1], list[at]];
      const kept = size(one.a1, two.a0, a);
      const weigh = (group: Group) => Math.max(size(group.a0, group.a1, a), size(group.b0, group.b1, b));
      const both = [one, two].every((group) => group.a1 > group.a0 && group.b1 > group.b0);
      if (kept >= 1 || kept * 3 > Math.min(weigh(one), weigh(two)) || (!both && kept > 0.3)) continue;
      list.splice(at - 1, 2, { a0: one.a0, a1: two.a1, b0: one.b0, b1: two.b1 });
      again = true;
      at--;
    }
  }
  // A word added next to its twin can be marked in two places: prefer the one that starts after a pause.
  for (const [at, group] of list.entries()) {
    const added = group.a0 === group.a1;
    if (!added && group.b0 !== group.b1) continue;
    const side = added ? b : a;
    let [from, to] = added ? [group.b0, group.b1] : [group.a0, group.a1];
    const before = list[at - 1];
    const after = list[at + 1];
    const low = before ? (added ? before.b1 : before.a1) : 0;
    const high = after ? (added ? after.b0 : after.a0) : side.length;
    const first = from;
    while (from > low && side[from - 1].key === side[to - 1].key) {
      from--;
      to--;
    }
    const value = (p: number, q: number) => {
      const left = side[p - 1]?.key;
      const ends = side[q - 1]?.key;
      return (!left || /^[.;:\n]$/.test(left) ? 3 : left === "," ? 1 : 0) + (/^[.;:]$/.test(ends) ? 2 : 0) + (/^[,;]$/.test(side[p]?.key) && !/^[,;.:]$/.test(ends) ? 2 : 0) - (/^[.,;:)]$/.test(side[p]?.key) && /^[.,;:)]$/.test(ends) ? 1 : 0);
    };
    let best = first;
    let top = value(first, first + to - from);
    for (let p = from, q = to; ; p++, q++) {
      const now = value(p, q);
      if (now > top) [best, top] = [p, now];
      if (q >= high || side[p].key !== side[q].key) break;
    }
    const shift = best - first;
    group.a0 += shift;
    group.a1 += shift;
    group.b0 += shift;
    group.b1 += shift;
  }
  return list.filter((group) => group.a1 > group.a0 || group.b1 > group.b0);
}

/** Word by word. The pieces cover both texts whole, spaces included. */
export function compareText(textA: string, textB: string, rules: Rules = {}): Span[] {
  const a = tokens(textA, rules);
  const b = tokens(textB, rules);
  const spans: Span[] = [];
  let x = 0;
  let y = 0;
  const put = (op: Span["op"], endA: number, endB: number) => {
    const [toA, toB] = [Math.max(x, endA), Math.max(y, endB)];
    if (toA > x || toB > y) spans.push({ op, a: [x, toA], b: [y, toB] });
    x = toA;
    y = toB;
  };
  const edge = (side: Token[], at: number, text: string) => ({ last: at ? side[at - 1].to : 0, next: side[at]?.from ?? text.length });
  for (const { a0, a1, b0, b1 } of groups(a, b)) {
    const [startA, startB] = [edge(a, a0, textA), edge(b, b0, textB)];
    const [endA, endB] = [edge(a, a1, textA), edge(b, b1, textB)];
    const swap = a1 > a0 && b1 > b0;
    const final = a1 === a.length && b1 === b.length;
    // Where the space goes: with the new words, or with what follows them.
    const [mine, other] = b1 > b0 ? [startB, startA] : [startA, startB];
    const tight = swap || (mine.last === mine.next && other.next > other.last);
    // "limpio." and "limpio y pintado.": the space came with the new words.
    const lead = !swap && other.last === other.next && mine.next > mine.last;
    const from = (one: { last: number; next: number }) => (!swap && (tight || final || lead) ? one.last : one.next);
    const to = (one: { last: number; next: number }) => (tight && !final ? one.last : one.next);
    put("=", from(startA), from(startB));
    // One side stays still while the other moves.
    const [stopA, stopB] = [a1 > a0 ? to(endA) : x, b1 > b0 ? to(endB) : y];
    put("-", stopA, y);
    put("+", x, stopB);
  }
  put("=", textA.length, textB.length);
  return spans;
}

/* ---------- paragraphs ---------- */
const MOST = 6;
/** What a paragraph has to share with another to be seen as the same one, edited. */
const LOSS = 0.65;

interface Bag {
  total: number;
  counts: Map<string, [amount: number, weight: number]>;
}
function bag(list: Token[]): Bag {
  const counts: Bag["counts"] = new Map();
  let total = 0;
  for (const { key, weight } of list) {
    const one = counts.get(key);
    if (one) one[0]++;
    else counts.set(key, [1, weight]);
    total += weight;
  }
  return { total, counts };
}
function shared(one: Bag, two: Bag): number {
  const [small, big] = one.counts.size < two.counts.size ? [one, two] : [two, one];
  let sum = 0;
  for (const [key, [amount, weight]] of small.counts) {
    const other = big.counts.get(key);
    if (other) sum += Math.min(amount, other[0]) * weight;
  }
  return sum;
}
const join = (one: Bag, two: Bag): Bag => {
  const counts: Bag["counts"] = new Map([...one.counts].map(([key, [amount, weight]]) => [key, [amount, weight]]));
  for (const [key, [amount, weight]] of two.counts) counts.set(key, [(counts.get(key)?.[0] ?? 0) + amount, weight]);
  return { total: one.total + two.total, counts };
};

/** Pairs that must be the same paragraph: equal, unique, and in the same order on both sides. */
function anchors(a: string[], b: string[]): [number, number][] {
  const places = (side: string[]) => {
    const seen = new Map<string, number>();
    side.forEach((key, at) => seen.set(key, seen.has(key) ? -1 : at));
    return seen;
  };
  const inB = places(b);
  const pairs: [number, number][] = [];
  for (const [key, at] of places(a)) if (at >= 0 && key && (inB.get(key) ?? -1) >= 0) pairs.push([at, inB.get(key)!]);
  pairs.sort((one, two) => one[0] - two[0]);
  // Longest run that goes forward in both.
  const tops: number[] = [];
  const before: number[] = [];
  pairs.forEach(([, y], at) => {
    let low = 0;
    let high = tops.length;
    while (low < high) {
      const half = (low + high) >> 1;
      if (pairs[tops[half]][1] < y) low = half + 1;
      else high = half;
    }
    before[at] = low ? tops[low - 1] : -1;
    tops[low] = at;
  });
  const out: [number, number][] = [];
  for (let at = tops.at(-1) ?? -1; at >= 0; at = before[at]) out.push(pairs[at]);
  return out.reverse();
}

type Pair = [a: number[], b: number[]];
/** Best way to line up the paragraphs left between two anchors. */
function lineUp(bagsA: Bag[], bagsB: Bag[], a0: number, a1: number, b0: number, b1: number): Pair[] {
  const n = a1 - a0;
  const m = b1 - b0;
  if (!n || !m) return [...Array.from({ length: n }, (_, at): Pair => [[a0 + at], []]), ...Array.from({ length: m }, (_, at): Pair => [[], [b0 + at]])];
  // Two huge texts with nothing equal: by halves, so the table fits in memory.
  if (n * m > 1_500_000) {
    const [halfA, halfB] = [a0 + (n >> 1), b0 + (m >> 1)];
    return [...lineUp(bagsA, bagsB, a0, halfA, b0, halfB), ...lineUp(bagsA, bagsB, halfA, a1, halfB, b1)];
  }
  const score = new Float64Array((n + 1) * (m + 1));
  const step = new Uint8Array((n + 1) * (m + 1));
  const at = (x: number, y: number) => x * (m + 1) + y;
  const gain = (common: number, total: number, extra: number) => 2 * common - LOSS * (total - 2 * common) - extra * 0.4;
  for (let x = n; x >= 0; x--) {
    for (let y = m; y >= 0; y--) {
      if (x === n && y === m) continue;
      let best = -1;
      let how = 0;
      const offer = (value: number, code: number) => {
        if (value > best) [best, how] = [value, code];
      };
      if (x < n) offer(score[at(x + 1, y)], 1);
      if (y < m) offer(score[at(x, y + 1)], 2);
      if (x < n && y < m) {
        const one = bagsA[a0 + x];
        const two = bagsB[b0 + y];
        const common = shared(one, two);
        offer(score[at(x + 1, y + 1)] + gain(common, one.total + two.total, 0), 3);
        // Split in several, or several joined in one.
        if (common > 0.5) {
          for (const flip of [false, true]) {
            const whole = flip ? two : one;
            const side = flip ? bagsA : bagsB;
            const [start, end] = flip ? [a0 + x, a1] : [b0 + y, b1];
            let sum = side[start];
            let last = common;
            for (let extra = 1; extra < MOST && start + extra < end; extra++) {
              if (sum.total > whole.total * 1.3) break;
              const more = side[start + extra];
              sum = join(sum, more);
              const now = shared(whole, sum);
              // Every part has to bring something of its own.
              if (now - last < more.total * 0.5) break;
              last = now;
              offer(score[flip ? at(x + extra + 1, y + 1) : at(x + 1, y + extra + 1)] + gain(now, whole.total + sum.total, extra), 3 + extra + (flip ? MOST : 0));
            }
          }
        }
      }
      score[at(x, y)] = best;
      step[at(x, y)] = how;
    }
  }
  const out: Pair[] = [];
  const run = (from: number, count: number) => Array.from({ length: count }, (_, k) => from + k);
  for (let x = 0, y = 0; x < n || y < m; ) {
    const how = step[at(x, y)];
    const across = how === 2 ? 0 : how > 3 + MOST ? how - 3 - MOST + 1 : 1;
    const down = how === 1 ? 0 : how > 3 && how <= 3 + MOST ? how - 3 + 1 : 1;
    out.push([run(a0 + x, across), run(b0 + y, down)]);
    x += across;
    y += down;
  }
  return out;
}

export const textOf = (blocks: Block[], some: number[]): string => some.map((at) => blocks[at].text).join("\n");
const labelKey = (block: Block) => block.label.toLowerCase().replace(/[\s.()\-–—:]/g, "");

/** The whole comparison, in reading order. */
export function compare(a: Block[], b: Block[], rules: Rules = {}): Row[] {
  const wordsA = a.map(({ text }) => tokens(text, rules));
  const wordsB = b.map(({ text }) => tokens(text, rules));
  const keysA = wordsA.map((list) => list.map(({ key }) => key).join(" "));
  const keysB = wordsB.map((list) => list.map(({ key }) => key).join(" "));
  const bagsA = wordsA.map(bag);
  const bagsB = wordsB.map(bag);
  const pairs: Pair[] = [];
  let x = 0;
  let y = 0;
  const reach = (toA: number, toB: number) => {
    // Equal ends first, so that repeated lines stay with their neighbours.
    while (x < toA && y < toB && keysA[x] === keysB[y]) pairs.push([[x++], [y++]]);
    let tail = 0;
    while (toA - tail > x && toB - tail > y && keysA[toA - tail - 1] === keysB[toB - tail - 1]) tail++;
    pairs.push(...lineUp(bagsA, bagsB, x, toA - tail, y, toB - tail));
    for (let at = tail; at > 0; at--) pairs.push([[toA - at], [toB - at]]);
    x = toA;
    y = toB;
  };
  for (const [atA, atB] of anchors(keysA, keysB)) reach(atA, atB);
  reach(a.length, b.length);

  const rows = pairs.map(([some, others]): Row => {
    const [textA, textB] = [textOf(a, some), textOf(b, others)];
    if (!others.length) return { kind: "del", a: some, b: others, spans: [{ op: "-", a: [0, textA.length], b: [0, 0] }] };
    if (!some.length) return { kind: "add", a: some, b: others, spans: [{ op: "+", a: [0, 0], b: [0, textB.length] }] };
    const spans = compareText(textA, textB, rules);
    const same = spans.every((span) => span.op === "=");
    const number = some.length === 1 && others.length === 1 && labelKey(a[some[0]]) !== labelKey(b[others[0]]);
    return { kind: same ? "same" : "edit", a: some, b: others, spans, ...(number && { number }) };
  });
  // Removed before added, when both stand in the same place.
  for (let from = 0; from < rows.length; from++) {
    let to = from;
    while (to < rows.length && (rows[to].kind === "del" || rows[to].kind === "add")) to++;
    if (to - from > 1) rows.splice(from, to - from, ...rows.slice(from, to).sort((one, two) => (one.kind === two.kind ? 0 : one.kind === "del" ? -1 : 1)));
    from = Math.max(from, to - 1);
  }
  findMoves(rows, bagsA, bagsB, keysA, keysB, a, b, rules);
  return rows;
}

/** What was taken out of one place and put in another. */
function findMoves(rows: Row[], bagsA: Bag[], bagsB: Bag[], keysA: string[], keysB: string[], a: Block[], b: Block[], rules: Rules): void {
  const gone = rows.flatMap((row, at) => (row.kind === "del" ? [at] : []));
  const come = new Set(rows.flatMap((row, at) => (row.kind === "add" ? [at] : [])));
  if (gone.length * come.size > 1_000_000) return;
  const offers: [value: number, from: number, to: number][] = [];
  for (const from of gone) {
    const one = bagsA[rows[from].a[0]];
    for (const to of come) {
      const two = bagsB[rows[to].b[0]];
      const equal = keysA[rows[from].a[0]] === keysB[rows[to].b[0]] && one.total >= 1;
      const alike = equal ? 1 : one.total >= 5 && two.total >= 5 ? (2 * shared(one, two)) / (one.total + two.total) : 0;
      if (alike >= 0.75) offers.push([alike + one.total / 1e6, from, to]);
    }
  }
  const used = new Set<number>();
  for (const [, from, to] of offers.sort((one, two) => two[0] - one[0])) {
    if (used.has(from) || used.has(to)) continue;
    used.add(from).add(to);
    rows[from].twin = to;
    rows[to].twin = from;
    // What also changed on the way is marked inside.
    const spans = compareText(a[rows[from].a[0]].text, b[rows[to].b[0]].text, rules);
    rows[from].spans = rows[to].spans = spans;
  }
}

export interface Bit {
  op: "=" | "-" | "+";
  text: string;
  /** Which span of the row it is. */
  span: number;
}
/** A row as it reads in the old version, in the new one, or in both at once. */
export function bits(row: Row, a: Block[], b: Block[], side: "a" | "b" | "both"): Bit[] {
  // The two halves of something that moved are compared with each other.
  if (row.twin !== undefined) side = row.kind === "del" ? "a" : "b";
  const textA = side === "b" ? "" : textOf(a, row.a);
  const textB = side === "a" ? "" : textOf(b, row.b);
  return row.spans
    .map(({ op, a: from, b: to }, span): Bit => ({ op, span, text: op === "-" || (op === "=" && side === "a") ? textA.slice(...from) : textB.slice(...to) }))
    .filter(({ op, text }) => text && !(side === "a" && op === "+") && !(side === "b" && op === "-"));
}

/* ---------- the list of changes ---------- */
export type ChangeKind = "swap" | "add" | "del" | "move";
export interface Change {
  id: number;
  row: number;
  kind: ChangeKind;
  before: string;
  after: string;
  /** Touches an amount, a date, a percentage or a term. */
  figure: boolean;
  /** First span of the row that belongs to it. */
  span: number;
}
const FIGURE = /\d|[$€£%]|\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|january|february|march|april|june|july|august|september|october|november|december|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|veinte|veinti\p{L}+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|cientos|doscient[oa]s|trescient[oa]s|cuatrocient[oa]s|quinient[oa]s|seiscient[oa]s|setecient[oa]s|ochocient[oa]s|novecient[oa]s|mil|mill[oó]n|millones|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|janeiro|fevereiro|março|maio|junho|julho|setembro|outubro|novembro|dezembro|dois|duas|três|quatro|sete|oito|dez|onze|doze|quinze|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|cem|duzent[oa]s|trezent[oa]s|quinhent[oa]s|milhão|milhões|janvier|février|mars|avril|juin|juillet|août|septembre|octobre|novembre|décembre|deux|trois|quatre|cinq|sept|huit|neuf|dix|douze|vingts?|trente|quarante|cinquante|soixante|cents?|mille|millions?|januar|februar|märz|mai|juni|juli|oktober|dezember|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwanzig|dreißig|vierzig|fünfzig|sechzig|siebzig|achtzig|neunzig|\p{L}*hundert\p{L}*|\p{L}*tausend\p{L}*|million(?:en)?|gennaio|febbraio|aprile|maggio|giugno|luglio|settembre|ottobre|dicembre|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|quindici|venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta|cento|duecento|trecento|cinquecento|mila|milion[ei])\b/iu;

export function changes(rows: Row[], a: Block[], b: Block[]): Change[] {
  const out: Change[] = [];
  const add = (row: number, kind: ChangeKind, before: string, after: string, span: number) =>
    out.push({ id: out.length, row, kind, before: before.trim(), after: after.trim(), figure: kind !== "move" && FIGURE.test(`${before} ${after}`), span });
  rows.forEach((row, at) => {
    const [textA, textB] = [textOf(a, row.a), textOf(b, row.b)];
    if (row.twin !== undefined) {
      if (row.kind !== "add") return;
      add(at, "move", "", textB, 0);
      inside(at, row, textOf(a, rows[row.twin].a), textB);
    } else if (row.kind === "del") add(at, "del", textA, "", 0);
    else if (row.kind === "add") add(at, "add", "", textB, 0);
    else if (row.kind === "edit") inside(at, row, textA, textB);
  });
  function inside(at: number, { spans }: Row, textA: string, textB: string) {
    for (let n = 0; n < spans.length; n++) {
      if (spans[n].op === "=") continue;
      const pair = spans[n].op === "-" && spans[n + 1]?.op === "+";
      const before = spans[n].op === "-" ? textA.slice(...spans[n].a) : "";
      const after = pair ? textB.slice(...spans[n + 1].b) : spans[n].op === "+" ? textB.slice(...spans[n].b) : "";
      add(at, pair ? "swap" : before ? "del" : "add", before, after, n);
      if (pair) n++;
    }
  }
  return out;
}
