import { WorkerEntrypoint } from "cloudflare:workers";
import { api, reply } from "./api";
import { hash } from "./store";
import { visit } from "./visit";

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    // The host that serves people's pages must never answer as the editor's server.
    const shared = env.API_ORIGIN === env.LINK_ORIGIN;
    const toApi = shared ? url.pathname.startsWith("/api/") : url.host === new URL(env.API_ORIGIN).host;
    return toApi ? api(request, env, url.pathname) : visit(request, env, context, url.pathname);
  },
} satisfies ExportedHandler<Env>;

/**
 * The same editor for the Worker that serves assistants (`web/apps/agents`).
 * Only a Worker of this account with a service binding can reach it.
 */
export class Agents extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const who = await hash(request.headers.get("Authorization") ?? "");
    return reply(request, this.env, new URL(request.url).pathname, who, { "Cache-Control": "no-store" });
  }
}
