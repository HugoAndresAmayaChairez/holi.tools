import type { APIRoute } from "astro";
import { AGENTS } from "../../lib/site";

/** Where programs that look for servers on a domain find ours. */
export const GET: APIRoute = ({ site }) =>
  Response.json({
    specVersion: "1.0",
    entries: AGENTS
      ? [["holi", "mcp"], ["holi-open", "open"]].map(([name, path]) => ({
          identifier: `urn:air:${site!.host}:mcp:${name}`,
          type: "application/mcp-server-card+json",
          url: `${AGENTS}/${path}/server-card`,
        }))
      : [],
  });
