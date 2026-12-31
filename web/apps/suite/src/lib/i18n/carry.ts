import { createHash } from "node:crypto";
import { PACKS, type Lang } from ".";
import { has, PAGES, pathOf, type PageId } from "../site";
import { LANGS } from "./langs";
import type { Carried } from "./types";

/** The file a page loads with the texts of its language. Its name changes with its content, so browsers can keep it. */
const made = new Map<Lang, { name: string; url: string; body: string }>();
export function fileOf(lang: Lang) {
  const before = made.get(lang);
  if (before) return before;
  const { words, search, empty, tools } = PACKS![lang];
  const paths = Object.fromEntries((Object.keys(PAGES) as PageId[]).filter((page) => has(page, lang)).map((page) => [page, pathOf(page, lang)]));
  const all = { words, search, empty, tools, paths };
  const name = `${lang}.${createHash("sha256").update(JSON.stringify(all)).digest("hex").slice(0, 10)}`;
  const url = `/words/${name}.js`;
  const file = { name, url, body: `globalThis.holi=${JSON.stringify({ url, ...all } satisfies Carried)}` };
  made.set(lang, file);
  return file;
}
/** Spanish needs none: its texts are already in the code. */
export const files = () => LANGS.filter(({ id }) => id !== "es").map(({ id }) => fileOf(id));
