import { closePdf, newSource, photoPage, PdfTrouble, type MakeJob } from "../../lib/pdf/engine";
import { packLine, WATER } from "../../lib/pdf/ink";
import { encode, type Item } from "../../lib/pdf/plan";
import { pageSize } from "../../lib/pdf/view";
import { arts, pixelsOf } from "./arts";
import { inkOf, waterArt } from "./ink";
import { blobOf, coversOf, isGarbled, pageKey, readingOf, shoot } from "./readings";
import { app, docs, used, viewOf } from "./state";

/** Everything the engine needs to make some files. "bare" leaves out numbers, watermark, compression and password. */
export type Kind = "pdf" | "shots" | "bare";

/** Pages with covered parts, turned into pictures. */
const burned = new Map<string, Promise<{ id: number; blob: Blob }>>();
const DPI = 200;
const flat = (item: Item, kind: Kind) => coversOf(item).length > 0 || kind === "bare" && !!readingOf(item) && isGarbled(item);
function burn(item: Item): Promise<{ id: number; blob: Blob }> {
  const key = pageKey(item);
  const known = burned.get(key);
  if (known) return known;
  const made = shoot(item, DPI, 0).then(async ({ canvas, size }) => {
    const blob = await blobOf(canvas, "image/jpeg", 0.92);
    return { id: newSource(), blob: await photoPage(blob, { size: "photo", margin: 0 }, [size.width, size.height]) };
  });
  burned.set(key, made);
  made.catch(() => burned.delete(key));
  return made;
}
function sweepBurned() {
  const now = new Set(app.state.items.filter((item) => flat(item, "bare")).map(pageKey));
  for (const [key, made] of burned) {
    if (now.has(key)) continue;
    burned.delete(key);
    void made.then(({ id }) => closePdf(id)).catch(() => undefined);
  }
}

/** What changes the result besides the pages themselves. */
export function lookOf(groups: Item[][], kind: Kind): unknown[] {
  const { level, target, numbers, water, words } = app.state.settings;
  const versions = used().map((doc) => [doc.id, doc.version]);
  const read = words ? groups.flat().map((item) => readingOf(item)).map((reading) => reading && [reading.turn, reading.text.length, reading.words.length]) : 0;
  const pages = groups.map((group) => group.map(({ source, page, turn, marks }) => [source, page, turn, marks]));
  // Numbers depend on the place of each page among all.
  const order = numbers && kind !== "bare" ? [numbers, app.state.items.map((item) => item.id), groups.map((group) => group.map((item) => item.id))] : 0;
  const strength = kind === "pdf" ? [level, level === "target" ? target : 0, app.password] : 0;
  return [kind, pages, versions, read, order, kind === "bare" ? 0 : water, strength, app.state.items.some((item) => coversOf(item).length)];
}

export async function prepare(groups: Item[][], kind: Kind, current: () => boolean, progress: (share: number) => void): Promise<MakeJob> {
  const { items, settings: { level, target, water, numbers } } = app.state;
  const password = app.password;
  sweepBurned();
  const sources = new Map<number, MakeJob["sources"][number]>();
  const covered = items.some((item) => coversOf(item).length);
  const pictures = new Map<string, number>();
  const pixels: MakeJob["arts"] = [];
  const lines: NonNullable<MakeJob["lines"]> = [];
  const plain = kind === "bare";
  const inked = !plain && !!(water || numbers);
  const order = new Map(items.map((item, at) => [item.id, at]));
  if (!plain && water) {
    const id = waterArt(water)?.id;
    const own = id && pixelsOf(id);
    if (own) {
      for (let at = 3; at < own.data.length; at += 4) own.data[at] *= water.alpha / 100;
      pictures.set(WATER, pixels.push(own) - 1);
    }
  }
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  let done = 0;
  const plans: Item[][] = [];
  for (const [at, group] of groups.entries()) {
    const plan: Item[] = [];
    for (const [page, item] of group.entries()) {
      const doc = docs.get(item.source)!;
      let own = item;
      if (flat(item, kind)) {
        const { id, blob } = await burn(item);
        sources.set(id, { id, blob });
        own = { ...item, source: id, page: 0 };
      } else sources.set(doc.id, { id: doc.id, blob: doc.pdf, password: doc.password });
      if (inked || readingOf(item)) {
        const size = await pageSize(viewOf(doc), item.page, item.turn);
        const ink = inkOf(item, order.get(item.id) ?? 0, items.length, size, plain);
        for (const line of ink.lines) lines.push([at, page, line.text, packLine(line)]);
        // Under what is placed by hand.
        if (ink.marks.length) own = { ...own, marks: [...ink.marks, ...own.marks] };
      }
      for (const { art } of own.marks) {
        if (pictures.has(art) || !arts.has(art)) continue;
        const made = pixelsOf(art);
        if (made) pictures.set(art, pixels.push(made) - 1);
      }
      plan.push(own);
      if (!current()) throw new PdfTrouble("stale");
      progress(++done / total);
    }
    plans.push(plan);
  }
  return {
    sources: [...sources.values()], groups: plans.map((plan) => encode(plan, pictures)), arts: pixels, lines, clean: covered,
    level: kind === "pdf" ? level : "none", target: target * 1000, password: (kind === "pdf" && password) || undefined,
  };
}
