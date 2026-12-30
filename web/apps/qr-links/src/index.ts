import { api } from "./api";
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
