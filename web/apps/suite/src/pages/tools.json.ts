import type { APIRoute } from "astro";
import { say } from "../lib/i18n";
import { LANGS } from "../lib/site";
import { hrefOf } from "../lib/landings";
import { tasksOf } from "../lib/tasks";
import { nameOf, TOOLS } from "../lib/tools";

/** Every task with its link, for assistants that recommend tools. */
export const GET: APIRoute = ({ site }) =>
  Response.json({
    tools: TOOLS.filter((tool) => tool.page).map((tool) =>
      Object.fromEntries(LANGS.map(({ id }) => [id, {
        name: nameOf(tool, id),
        tasks: tasksOf(id).filter((task) => task.tool === tool.id).map((task) => ({ name: say(id)(task.name), url: new URL(hrefOf(task, id), site).href })),
      }]))),
  });
