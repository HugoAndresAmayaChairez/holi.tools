import type { APIRoute } from "astro";
import { guidesIn } from "../lib/guides";
import { say } from "../lib/i18n";
import { hrefOf } from "../lib/landings";
import { AGENTS, LANGS, LIVE, PAGES, type PageId } from "../lib/site";
import { TASKS, tasksOf } from "../lib/tasks";
import { TOOLS } from "../lib/tools";

/** A plain summary for assistants that recommend tools: every task with the address that opens it ready. */
export const GET: APIRoute = ({ site }) => {
  const full = (path: string) => new URL(path, site).href;
  const line = (page: PageId) => `- [${PAGES[page].en.title.split(" | ")[0]}](${full(PAGES[page].en.path)}): ${PAGES[page].en.description}`;
  const tools = TOOLS.filter((tool) => tool.page).map((tool) => {
    const { path, description } = PAGES[tool.page!].en;
    const tasks = TASKS.filter((task) => task.tool === tool.id).map((task) => `- ${LANGS.filter(({ id }) => tasksOf(id).includes(task)).map(({ id }) => `[${say(id)(task.name)}](${full(hrefOf(task, id))})`).join(" · ")}`);
    return `## ${tool.name}\n\n[Holi ${tool.name}](${full(path)}): ${description}\n\n${tasks.join("\n")}`;
  });
  const guides = LANGS.flatMap(({ id: lang }) => guidesIn(lang).map((guide) => `- [${guide.heading}](${full(guide.path)}): ${guide.description}`));
  return new Response(
    `# Holi

> ${PAGES.home.en.description}

- Free, with no account, no ads, no watermark and no daily limit.
- A person opens the page and chooses their file. The address of a task opens the tool with that task ready.
- Files are processed in the visitor's browser and are not uploaded. In Drop they go from one device to another, encrypted.${LIVE ? "\n- Editable QR codes and hosted pages are the exception: their content is kept on Holi's server because it has to stay online." : ""}
- Available in ${new Intl.ListFormat("en").format(LANGS.map(({ id }) => new Intl.DisplayNames("en", { type: "language" }).of(id)!))}. Each task below has its address in each language; a few tools are only in English and Spanish.

${tools.join("\n\n")}

## Guides

${guides.join("\n")}

${AGENTS ? `## For AI agents\n\n- MCP server (Streamable HTTP, sign in with OAuth): ${AGENTS}/mcp. Creates and changes editable QR codes and hosted pages, and reads their visits.\n- MCP server without sign-in: ${AGENTS}/open. Makes permanent QR codes and lists the tools.\n- [Every task with its link, as JSON](${new URL("/tools.json", site).href})\n${line("agents")}\n\n` : ""}## About

${line("privacy")}
${line("news")}
`,
    { headers: { "Content-Type": "text/plain; charset=utf-8" } },
  );
};
