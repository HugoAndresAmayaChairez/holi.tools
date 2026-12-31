import type { APIRoute } from "astro";
import { GUIDES, pathsOf } from "../lib/guides";
import { LANDINGS } from "../lib/landings";
import { LANGS, PAGE_IDS, pathOf, type Meta } from "../lib/site";

export const GET: APIRoute = ({ site }) => {
  const full = (path: string) => new URL(path, site).href;
  const pages: { paths: Meta["paths"]; date?: string }[] = [
    ...PAGE_IDS.map((page) => ({ paths: Object.fromEntries(LANGS.map(({ id }) => [id, pathOf(page, id)])) })),
    ...LANDINGS.map((landing) => ({ paths: Object.fromEntries(LANGS.map(({ id }) => [id, landing[id].path])) })),
    // A guide in two languages is one entry here, listed once by its first language.
    ...GUIDES.filter((guide) => Object.values(pathsOf(guide))[0] === guide.path).map((guide) => ({ paths: pathsOf(guide), date: guide.updated ?? guide.date })),
  ];
  const entries = pages.flatMap(({ paths, date }) => {
    const all = Object.entries(paths);
    const others = [...all, ["x-default", paths.en ?? all[0][1]]].map(([lang, path]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${full(path)}"/>`).join("");
    return all.map(([, path]) => `<url><loc>${full(path)}</loc>${date ? `<lastmod>${date}</lastmod>` : ""}${others}</url>`);
  });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join("\n")}\n</urlset>\n`,
    { headers: { "Content-Type": "application/xml; charset=utf-8" } },
  );
};
