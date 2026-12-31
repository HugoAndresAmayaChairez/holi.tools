import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { newKey } from "@holi/qr-live";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HOST = "http://localhost:8797";
const SITE = "http://localhost:8796";
const BACK = "https://claude.ai/api/mcp/auth_callback";
let server: ChildProcess;
let site: Server;
let disk: string;

beforeAll(async () => {
  const names = { name: "PDF", tasks: [{ name: "Unir varios PDF en uno", url: "https://holi.tools/es/pdf/" }] };
  site = createServer((_, reply) => reply.end(JSON.stringify({ tools: [{ es: names, en: names }] })));
  await new Promise<void>((ready) => site.listen(8796, ready));
  disk = mkdtempSync(path.join(tmpdir(), "holi-agents-"));
  const here = path.join(import.meta.dirname, "..");
  const wrangler = path.join(here, "node_modules/.bin/wrangler");
  const codes = path.join(here, "../qr-links/wrangler.jsonc");
  execFileSync(wrangler, ["d1", "migrations", "apply", "holi-qr", "--local", "--persist-to", disk, "-c", codes], { env: { ...process.env, CI: "1" } });
  const values = { SELF: HOST, SITE, SEAL: randomBytes(32).toString("hex") };
  server = spawn(wrangler, ["dev", "-c", path.join(here, "wrangler.jsonc"), "-c", codes, "--port", "8797", "--persist-to", disk, ...Object.entries(values).flatMap(([key, value]) => ["--var", `${key}:${value}`])], { detached: true });
  let log = "";
  server.stdout?.on("data", (text) => (log += text));
  server.stderr?.on("data", (text) => (log += text));
  for (let tries = 0; tries < 200; tries++) {
    if (await fetch(`${HOST}/open/server-card`).then((reply) => reply.ok, () => false)) return;
    await new Promise((next) => setTimeout(next, 200));
  }
  throw new Error(`The server did not start\n${log}`);
});
afterAll(() => {
  if (server?.pid) process.kill(-server.pid);
  site?.close();
  rmSync(disk, { recursive: true, force: true });
});

const post = (route: string, body: unknown, headers = {}) =>
  fetch(HOST + route, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const permission = (body: object, origin = SITE) => post("/permission", body, { Origin: origin });
const exchange = (values: Record<string, string>) => fetch(`${HOST}/token`, { method: "POST", body: new URLSearchParams(values) });
const enroll = async (redirect = BACK) => (await (await post("/register", { client_name: "Claude", redirect_uris: [redirect] })).json()).client_id as string;
const verifier = randomBytes(32).toString("base64url");

/** Up to the page that asks for permission. */
async function begin(client: string, change: Record<string, string> = {}) {
  const ask = { client_id: client, redirect_uri: BACK, response_type: "code", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", state: "abc", resource: `${HOST}/mcp`, ...change };
  return fetch(`${HOST}/authorize?${new URLSearchParams(ask)}`, { redirect: "manual", headers: { "Accept-Language": "es-MX" } });
}
async function connect(key = newKey()) {
  const client = await enroll();
  const page = (await begin(client)).headers.get("Location")!;
  const { to } = await (await permission({ request: page.split("#")[1], answer: "yes", key })).json();
  const code = new URL(to).searchParams.get("code")!;
  return { client, page, to, code, grant: { grant_type: "authorization_code", client_id: client, redirect_uri: BACK, code, code_verifier: verifier } };
}
async function assistant(token: string, route = "/mcp") {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(HOST + route), { requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} } }));
  const use = async (name: string, input: object) => {
    const { content, isError } = (await client.callTool({ name, arguments: input as Record<string, unknown> })) as any;
    const text = content.filter((item: any) => item.type === "text").at(-1)?.text ?? "";
    return { content, isError, text, data: text.startsWith("{") ? JSON.parse(text) : null };
  };
  return { client, use };
}

describe("permission", () => {
  it("tells a new client where to ask", async () => {
    const reply = await post("/mcp", {});
    expect(reply.status).toBe(401);
    const place = /resource_metadata="([^"]+)"/.exec(reply.headers.get("WWW-Authenticate")!)![1];
    const resource = await (await fetch(place)).json();
    expect(resource.resource).toBe(`${HOST}/mcp`);
    const known = await (await fetch(`${resource.authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
    expect(known).toMatchObject({ issuer: HOST, code_challenge_methods_supported: ["S256"], client_id_metadata_document_supported: true });
  });

  it("goes from asking to a token that works, and the code only once", async () => {
    const { page, to, grant } = await connect();
    expect(page.startsWith(`${SITE}/es/conectar/#`)).toBe(true);
    expect(await (await permission({ request: page.split("#")[1] })).json()).toEqual({ name: "Claude", place: "claude.ai", local: false });
    expect(to.startsWith(BACK)).toBe(true);
    expect(new URL(to).searchParams.get("state")).toBe("abc");
    expect(new URL(to).searchParams.get("iss")).toBe(HOST);
    const tokens = await (await exchange(grant)).json();
    expect((await (await assistant(tokens.access_token)).client.listTools()).tools).toHaveLength(8);
    expect((await exchange(grant)).status).toBe(400);
    const again = await (await exchange({ grant_type: "refresh_token", client_id: grant.client_id, refresh_token: tokens.refresh_token })).json();
    expect((await (await assistant(again.access_token)).use("list_codes", {})).data.total).toBe(0);
    // One kind of sealed text cannot pass for another.
    expect((await post("/mcp", {}, { Authorization: `Bearer ${tokens.refresh_token}` })).status).toBe(401);
  });

  it("refuses what does not add up", async () => {
    const { grant } = await connect();
    expect((await exchange({ ...grant, code_verifier: "x".repeat(43) })).status).toBe(400);
    expect((await exchange({ ...grant, client_id: await enroll("https://example.com/") })).status).toBe(400);
    expect((await exchange({ ...grant, resource: "https://example.com/mcp" })).status).toBe(400);
    const client = await enroll();
    expect((await begin(client, { redirect_uri: "https://malo.example.com/" })).status).toBe(400);
    expect((await begin("made-up")).status).toBe(400);
    expect((await begin(client, { code_challenge_method: "plain" })).headers.get("Location")).toContain("error=invalid_request");
    for (const bad of ["javascript://x/%0aalert(1)", "http://example.com/", "data:text/html,x", "https://a@example.com/"]) {
      expect((await post("/register", { redirect_uris: [bad] })).status, bad).toBe(400);
    }
    const request = (await begin(client)).headers.get("Location")!.split("#")[1];
    expect((await permission({ request, answer: "yes", key: newKey() }, "https://malo.example.com")).status).toBe(403);
    expect((await (await permission({ request, answer: "yes", key: "HOLI-1" })).json()).error).toBe("key");
    expect((await (await permission({ request, answer: "no" })).json()).to).toContain("error=access_denied");
    expect((await permission({ request: `${request}x`, answer: "yes", key: newKey() })).status).toBe(400);
  });

  it("lets a program of the computer use another port", async () => {
    const client = await enroll("http://127.0.0.1:1000/callback");
    expect((await begin(client, { redirect_uri: "http://127.0.0.1:2345/callback" })).status).toBe(302);
    expect((await begin(client, { redirect_uri: "http://127.0.0.1:2345/other" })).status).toBe(400);
  });
});

describe("codes", () => {
  it("creates one, changes it and keeps it from others", async () => {
    const { use } = await assistant(newKey());
    const made = await use("create_editable_code", { url: "https://example.com/menu", name: "Cartel", works_until: "2030-01-31" });
    expect(made.content[0]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(made.data).toMatchObject({ name: "Cartel", opens: "https://example.com/menu", state: "on", rules: { until: "2030-01-31" } });
    const { id } = made.data;
    // The whole link works as the id, and what was not sent stays.
    const changed = await use("update_code", { id: made.data.link, url: "https://example.org/", iphone_url: "https://apps.apple.com/x" });
    expect(changed.data).toMatchObject({ name: "Cartel", opens: "https://example.org/", rules: { until: "2030-01-31", ios: "https://apps.apple.com/x" } });
    expect((await use("update_code", { id, paused: true, works_until: "" })).data).toMatchObject({ state: "paused", rules: { ios: "https://apps.apple.com/x" } });
    expect((await use("list_codes", { search: "cartel" })).data.codes).toHaveLength(1);
    expect((await use("get_visits", { id })).data).toEqual({ total: 0, days: {}, countries: {}, devices: {} });
    const other = await assistant(newKey());
    for (const [tool, input] of [["get_code", { id }], ["update_code", { id, url: "https://example.com" }], ["get_visits", { id }]] as const) {
      const refused = await other.use(tool, input);
      expect([refused.isError, refused.text]).toEqual([true, expect.stringContaining("No code with that id")]);
    }
  });

  it("creates a menu and changes only its title", async () => {
    const { use } = await assistant(newKey());
    const menu = [{ section: "Tacos", items: [{ name: "Setas", price: "$120" }] }];
    const { data } = await use("create_page", { kind: "menu", title: "La Terraza", language: "es", color: "night", menu });
    expect(data.page).toMatchObject({ theme: "night", menu: [{ a: "Tacos", head: true }, { a: "Setas", b: "$120" }] });
    const next = await use("update_code", { id: data.id, page: { title: "La Terraza 2" } });
    expect(next.data).toMatchObject({ name: "La Terraza 2", page: { theme: "night", menu: [{ a: "Tacos" }, { a: "Setas" }] } });
    expect((await use("update_code", { id: data.id, url: "https://example.com" })).isError).toBe(true);
  });

  it("explains a bad address", async () => {
    const { use } = await assistant(newKey());
    expect(await use("create_editable_code", { url: "menu", name: "x" })).toMatchObject({ isError: true, text: expect.stringContaining("complete public web address") });
    expect((await use("create_page", { kind: "links", title: "x", language: "es", links: [{ name: "a", url: "javascript:alert(1)" }] })).isError).toBe(true);
  });
});

describe("without permission", () => {
  it("draws codes and lists tools", async () => {
    const { client, use } = await assistant("", "/open");
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(["find_holi_tools", "make_qr_code"]);
    expect((await use("find_holi_tools", { language: "es" })).text).toContain("https://holi.tools/es/pdf/");
    const svg = await use("make_qr_code", { content: "https://example.com/?a=1&b=2", format: "svg" });
    expect(svg.content[0].text).toMatch(/^<svg/);
    expect(svg.text).toContain(`${SITE}/qr/#url=https%3A%2F%2Fexample.com%2F%3Fa%3D1%26b%3D2`);
    expect((await use("make_qr_code", { content: "ñ".repeat(2300) })).isError).toBe(true);
  });

  it("serves assistants of the 2025 protocol", async () => {
    const say = async (body: object) => (await post("/open", { jsonrpc: "2.0", ...body }, { Accept: "application/json, text/event-stream" })).text();
    expect(await say({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old", version: "1" } } })).toContain('"protocolVersion":"2025-06-18"');
    expect(await say({ id: 2, method: "tools/list", params: {} })).toContain("make_qr_code");
  });

  it("describes itself to programs that look for servers", async () => {
    const reply = await fetch(`${HOST}/mcp/server-card`);
    expect(reply.headers.get("Content-Type")).toBe("application/mcp-server-card+json");
    const card = await reply.json();
    expect(card.description.length).toBeLessThanOrEqual(100);
    expect(card.remotes).toEqual([{ type: "streamable-http", url: `${HOST}/mcp` }]);
  });
});
