import { readKey } from "@holi/qr-live";
import { codesOf, CodesError } from "./codes";
import { open, seal, toText } from "./seal";

/**
 * Permission for an assistant to use someone's codes (OAuth 2.1 with PKCE).
 * There are no accounts: the person allows it on the Holi site, whose browser
 * already has their key, and the assistant gets a sealed text instead of it.
 */
export interface Env {
  SELF: string;
  SITE: string;
  LINKS: string;
  SEAL: string;
  CODES: Fetcher;
  LIMIT: RateLimit;
  ONCE: RateLimit;
}

interface Client {
  name: string;
  redirects: string[];
}
interface Asked {
  client: string;
  name: string;
  redirect: string;
  challenge: string;
  state?: string;
}
type Granted = Pick<Asked, "client" | "redirect" | "challenge"> & { key: string };

const DAY = 86_400;
const NO_STORE = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200, headers: HeadersInit = NO_STORE) => Response.json(body, { status, headers });
const refuse = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);

/* ---------- Clients ---------- */

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
/** Schemes that would run or show something instead of opening an app. */
const NEVER = ["javascript:", "data:", "blob:", "file:", "vbscript:", "about:", "view-source:", "filesystem:", "ftp:", "ws:", "wss:"];

function isRedirect(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 500 || !URL.canParse(raw)) return false;
  const { protocol, hostname, hash, username } = new URL(raw);
  if (hash || username || NEVER.includes(protocol)) return false;
  return protocol !== "http:" || LOOPBACK.includes(hostname);
}
/** The same address; programs on a computer may use another port each time. */
function matches(known: string, asked: string): boolean {
  if (known === asked) return true;
  const [a, b] = [new URL(known), new URL(asked)];
  if (a.protocol !== "http:" || !LOOPBACK.includes(a.hostname)) return false;
  b.port = a.port;
  return a.href === b.href;
}
function readClient(raw: any): Client | null {
  const redirects = raw?.redirect_uris;
  if (!Array.isArray(redirects) || !redirects.length || redirects.length > 10 || !redirects.every(isRedirect)) return null;
  return { name: String(raw.client_name ?? "").replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 60), redirects };
}

/** Registration without keeping anything: the id is the client itself, sealed. */
async function register(request: Request, env: Env): Promise<Response> {
  const raw = await request.json<any>().catch(() => null);
  const client = readClient(raw);
  if (!client) return refuse("invalid_redirect_uri", "Send one to ten redirect_uris that use https, a loopback address or the scheme of an app.");
  return json({
    client_id: await seal(env.SEAL, "client", client),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: client.name,
    redirect_uris: client.redirects,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  }, 201);
}

const MAX_DOCUMENT = 20_000;
/** A client is one we sealed, or the address of a document that describes it. */
async function findClient(env: Env, id: string): Promise<Client | null> {
  if (!id.startsWith("https://")) return open<Client>(env.SEAL, "client", id);
  if (id.length > 500 || !URL.canParse(id) || new URL(id).pathname === "/") return null;
  try {
    const reply = await fetch(id, { headers: { Accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(4000), cf: { cacheTtl: 300 } });
    if (reply.status !== 200 || !reply.body || Number(reply.headers.get("Content-Length") ?? 0) > MAX_DOCUMENT) return null;
    let text = "";
    for await (const part of reply.body.pipeThrough(new TextDecoderStream())) {
      text += part;
      if (text.length > MAX_DOCUMENT) return null;
    }
    const raw = JSON.parse(text);
    return raw?.client_id === id ? readClient(raw) : null;
  } catch {
    return null;
  }
}

/* ---------- Permission ---------- */

const back = (env: Env, asked: Pick<Asked, "redirect" | "state">, values: Record<string, string>): string => {
  const url = new URL(asked.redirect);
  for (const [name, value] of Object.entries({ ...values, ...(asked.state !== undefined && { state: asked.state }), iss: env.SELF })) url.searchParams.set(name, value);
  return url.href;
};

async function authorize(request: Request, env: Env): Promise<Response> {
  const ask = new URL(request.url).searchParams;
  const id = ask.get("client_id") ?? "";
  const redirect = ask.get("redirect_uri") ?? "";
  const client = await findClient(env, id);
  // Without a known client there is nowhere safe to send the person back to.
  if (!client || !isRedirect(redirect) || !client.redirects.some((known) => matches(known, redirect))) {
    return new Response("This app did not identify itself correctly, so Holi cannot connect it. Go back to the app and try again.\n\nEsta app no se identificó bien y Holi no la puede conectar. Vuelve a la app e intenta de nuevo.\n", { status: 400, headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
  }
  const state = ask.get("state") ?? undefined;
  const fail = (error: string) => Response.redirect(back(env, { redirect, state }, { error }), 302);
  if (ask.get("response_type") !== "code") return fail("unsupported_response_type");
  const challenge = ask.get("code_challenge") ?? "";
  if (ask.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(challenge)) return fail("invalid_request");
  if (!isUs(env, ask.get("resource"))) return fail("invalid_target");
  const asked: Asked = { client: id, name: client.name, redirect, challenge, state };
  const spanish = /^es\b/i.test(request.headers.get("Accept-Language") ?? "");
  // After the #, so the request is not sent again to any server on the way.
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: `${env.SITE}${spanish ? "/es/conectar/" : "/connect/"}#${await seal(env.SEAL, "request", asked, 900)}` } });
}
const isUs = (env: Env, resource: string | null) => !resource || [`${env.SELF}/mcp`, env.SELF].includes(resource.replace(/\/$/, ""));

/** What the Holi page shows before asking, and what it answers. Only that page may call it. */
async function decide(request: Request, env: Env): Promise<Response> {
  const headers = { ...NO_STORE, "Access-Control-Allow-Origin": env.SITE, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST", Vary: "Origin" };
  if (request.headers.get("Origin") !== env.SITE) return new Response("Forbidden", { status: 403 });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const body = await request.json<any>().catch(() => null);
  const asked = await open<Asked>(env.SEAL, "request", String(body?.request ?? ""));
  if (!asked) return json({ error: "ended" }, 400, headers);
  if (body.answer === "no") return json({ to: back(env, asked, { error: "access_denied" }) }, 200, headers);
  if (body.answer !== "yes") {
    const { protocol, hostname, host } = new URL(asked.redirect);
    const local = protocol === "http:";
    return json({ name: asked.name, place: local ? "" : protocol === "https:" ? host : protocol, local: local && LOOPBACK.includes(hostname) }, 200, headers);
  }
  const key = readKey(String(body.key ?? ""));
  if (!key) return json({ error: "key" }, 400, headers);
  try {
    await codesOf(env.CODES, key).list();
  } catch (error) {
    return json({ error: error instanceof CodesError ? error.code : "server" }, 400, headers);
  }
  const { client, redirect, challenge } = asked;
  const granted: Granted = { client, redirect, challenge, key };
  return json({ to: back(env, asked, { code: await seal(env.SEAL, "code", granted, 60) }) }, 200, headers);
}

export const sha = async (text: string) => toText(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));

async function token(request: Request, env: Env): Promise<Response> {
  const form = new URLSearchParams(await request.text());
  const ask = (name: string) => form.get(name) ?? "";
  if (!isUs(env, form.get("resource"))) return refuse("invalid_target", "This server only gives access to itself.");
  const client = ask("client_id");
  let key = "";
  if (ask("grant_type") === "authorization_code") {
    const code = ask("code");
    const granted = await open<Granted>(env.SEAL, "code", code);
    const good = granted && granted.client === client && granted.redirect === ask("redirect_uri") && granted.challenge === (await sha(ask("code_verifier")));
    if (!good || !(await env.ONCE.limit({ key: await sha(code) })).success) return refuse("invalid_grant", "The code ended, was used or belongs to another app.");
    key = granted.key;
  } else if (ask("grant_type") === "refresh_token") {
    const kept = await open<{ client: string; key: string }>(env.SEAL, "refresh", ask("refresh_token"));
    if (!kept || kept.client !== client) return refuse("invalid_grant", "Connect Holi again.");
    try {
      await codesOf(env.CODES, kept.key).list();
    } catch (error) {
      // Changing the key is how a person takes the permission back.
      if (error instanceof CodesError && error.code === "retired") return refuse("invalid_grant", error.message);
    }
    key = kept.key;
  } else return refuse("unsupported_grant_type", "Use authorization_code or refresh_token.");
  return json({
    access_token: await seal(env.SEAL, "access", { key }, 7 * DAY),
    token_type: "Bearer",
    expires_in: 7 * DAY,
    refresh_token: await seal(env.SEAL, "refresh", { client, key }, 365 * DAY),
    scope: "codes",
  });
}

/** The key behind a request to the MCP server. Someone's own Holi key works too. */
export async function keyOf(request: Request, env: Env): Promise<string> {
  const text = /^Bearer +(.+)$/i.exec(request.headers.get("Authorization") ?? "")?.[1] ?? "";
  return readKey(text) || ((await open<{ key: string }>(env.SEAL, "access", text))?.key ?? "");
}
export const askToSignIn = (request: Request, env: Env): Response =>
  Response.json({ error: "invalid_token", error_description: "Connect Holi first." }, {
    status: 401,
    headers: { "WWW-Authenticate": `Bearer ${request.headers.has("Authorization") ? 'error="invalid_token", ' : ""}resource_metadata="${env.SELF}/.well-known/oauth-protected-resource/mcp", scope="codes"` },
  });

/** Answers what belongs to permissions, or nothing when the address is for someone else. */
export async function auth(request: Request, env: Env, path: string): Promise<Response | null> {
  if (path === "/permission") return decide(request, env);
  const route = `${request.method} ${path.replace(/\/mcp$/, "")}`;
  if (route === "GET /.well-known/oauth-protected-resource") {
    return json({ resource: `${env.SELF}/mcp`, authorization_servers: [env.SELF], scopes_supported: ["codes"], bearer_methods_supported: ["header"], resource_name: "Holi", resource_documentation: `${env.SITE}/agents/` });
  }
  if (route === "GET /.well-known/oauth-authorization-server") {
    return json({
      issuer: env.SELF,
      authorization_endpoint: `${env.SELF}/authorize`,
      token_endpoint: `${env.SELF}/token`,
      registration_endpoint: `${env.SELF}/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["codes"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  }
  if (route === "POST /register") return register(request, env);
  if (route === "GET /authorize") return authorize(request, env);
  if (route === "POST /token") return token(request, env);
  return null;
}
