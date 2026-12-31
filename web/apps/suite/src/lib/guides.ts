import { TASKS } from "./tasks";
import type { MarkdownInstance } from "astro";
import { LANGS, type Meta } from "./site";
import type { Lang } from "./i18n";

/** What each file in `src/guides/<language>/` says at the top. The same file name in both folders is the same guide. */
interface Head {
  path: string;
  title: string;
  description: string;
  heading: string;
  lead: string;
  /** Day it was written and, later, last reviewed. */
  date: string;
  updated?: string;
  /** Task offered at the top, from `tasks.ts`. */
  task: string;
  also: string[];
}
export interface Guide extends Head {
  id: string;
  lang: Lang;
  Content: MarkdownInstance<Head>["Content"];
}

export const GUIDES: Guide[] = Object.entries(import.meta.glob<MarkdownInstance<Head>>("../guides/*/*.md", { eager: true })).map(([file, { frontmatter, Content }]) => {
  const [, lang, id] = /(\w+)\/([^/]+)\.md$/.exec(file)!;
  return { ...frontmatter, id, lang: lang as Lang, Content };
  // A guide waits for its tool: editable codes and pages need their server.
}).filter((guide) => TASKS.some((task) => task.id === guide.task));
export const guidesIn = (lang: Lang) => GUIDES.filter((guide) => guide.lang === lang);

export const pathsOf = (guide: Guide): Meta["paths"] =>
  Object.fromEntries(LANGS.flatMap(({ id }) => GUIDES.filter((other) => other.id === guide.id && other.lang === id).map((other) => [id, other.path])));
/** The last part of the address, for the route that builds it. */
export const slugOf = (path: string): string => path.split("/").at(-2)!;
