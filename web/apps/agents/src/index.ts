import { createMcpHandler } from "@modelcontextprotocol/server";
import { askToSignIn, auth, keyOf, sha, type Env } from "./auth";
import { ABOUT, serverFor } from "./tools";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

/** Who we are and how to connect, for programs that look for servers. */
const card = (env: Env, path: string) => ({
  $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  ...ABOUT,
  ...(path === "/open" && { name: `${ABOUT.name}-open`, title: `${ABOUT.title} (no sign-in)` }),
  websiteUrl: `${env.SITE}/agents/`,
  repository: { url: "https://github.com/HugoAndresAmayaChairez/holi.tools", source: "github", subfolder: "web/apps/agents" },
  remotes: [{ type: "streamable-http", url: env.SELF + path }],
});

async function answer(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  const path = pathname.replace(/(.)\/$/, "$1");
  if (path === "/") return Response.redirect(`${env.SITE}/agents/`, 302);
  if (request.method === "GET" && /^\/(mcp|open)\/server-card$/.test(path)) {
    return new Response(JSON.stringify(card(env, path.replace("/server-card", ""))), { headers: { "Content-Type": "application/mcp-server-card+json", "Cache-Control": "public, max-age=3600" } });
  }
  const isMcp = path === "/mcp";
  const key = isMcp ? await keyOf(request, env) : "";
  // Hosted assistants share their addresses, so a person is counted by their key.
  const who = (key && (await sha(key))) || request.headers.get("CF-Connecting-IP") || "local";
  if (!(await env.LIMIT.limit({ key: who })).success) return Response.json({ error: "busy" }, { status: 429, headers: { "Retry-After": "60" } });
  if (isMcp || path === "/open") {
    if (isMcp && !key) return askToSignIn(request, env);
    return createMcpHandler(() => serverFor(env, key), { maxRequestBodySize: 300_000, onerror: () => {} }).fetch(request);
  }
  return (await auth(request, env, path)) ?? new Response("Not found", { status: 404 });
}

export default {
  async fetch(request, env) {
    // The page that gives permission has its own rules about who may call it.
    if (new URL(request.url).pathname === "/permission") return answer(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const made = await answer(request, env);
    const reply = new Response(made.body, made);
    for (const [name, value] of Object.entries(CORS)) reply.headers.set(name, value);
    return reply;
  },
} satisfies ExportedHandler<Env>;
