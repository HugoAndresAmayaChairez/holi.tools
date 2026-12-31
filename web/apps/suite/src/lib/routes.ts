import type { Lang } from "./i18n";
import { LANGS, has, pathOf, type PageId } from "./site";

/** The addresses of a page, one for each language that has it. The route file is named after the page: `[...pdfSign].astro`. */
export const routes = (page: PageId, on: unknown = true): { params: Record<string, string | undefined>; props: { lang: Lang } }[] =>
  on ? LANGS.filter(({ id }) => has(page, id)).map(({ id: lang }) => ({ params: { [page]: pathOf(page, lang).slice(1, -1) || undefined }, props: { lang } })) : [];
