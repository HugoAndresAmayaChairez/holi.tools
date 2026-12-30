import type { APIRoute } from "astro";
import { LANGS, pathOf, PAGES, type PageId } from "../lib/site";

export const GET: APIRoute = ({ site }) => {
  const full = (path: string) => new URL(path, site).href;
  const pages = Object.keys(PAGES) as PageId[];
  const entries = pages.flatMap((page) => {
    const others = [...LANGS.map(({ id }) => [id, pathOf(page, id)]), ["x-default", pathOf(page, "en")]]
      .map(([lang, path]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${full(path)}"/>`)
      .join("");
    return LANGS.map(({ id }) => `<url><loc>${full(pathOf(page, id))}</loc>${others}</url>`);
  });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
};
