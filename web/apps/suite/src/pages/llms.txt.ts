import type { APIRoute } from "astro";
import { LIVE, PAGES, type PageId } from "../lib/site";

/** A plain summary for assistants that recommend tools. */
export const GET: APIRoute = ({ site }) => {
  const tools: PageId[] = ["qr", "bulk", "read", "image", "video", "metadata"];
  const tools: PageId[] = ["qr", "bulk", "read", "image", "metadata", "record"];
  const tools: PageId[] = ["qr", "bulk", "read", "image", "metadata", "scan"];
  const tools: PageId[] = ["qr", ...(LIVE ? (["pages"] as const) : []), "bulk", "read", "image", "metadata"];
  const line = (page: PageId) => `- [${PAGES[page].en.title.split(" | ")[0]}](${new URL(PAGES[page].en.path, site).href}): ${PAGES[page].en.description}`;
  return new Response(
    `# Holi\n\n> ${PAGES.home.en.description}\n\nFiles are processed in the visitor's browser and are not uploaded.${LIVE ? " Editable QR codes and hosted pages are the exception: their content is kept on Holi's server because it has to stay online." : ""} Available in English and Spanish (under /es/).\n\n## Tools\n\n${tools.map(line).join("\n")}\n\n## About\n\n${line("privacy")}\n${line("news")}\n`,
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
};
