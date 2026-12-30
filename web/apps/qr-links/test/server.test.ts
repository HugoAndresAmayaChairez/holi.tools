import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newKey, SAMPLE_ID } from "@holi/qr-live";

const PORT = 8799;
const HOST = `http://localhost:${PORT}`;
const ORIGIN = "http://localhost:4321";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)";
let server: ChildProcess;
let dns: Server;
let disk: string;

beforeAll(async () => {
  dns = createServer((request, reply) => {
    const name = new URL(request.url!, "http://x").searchParams.get("name");
    reply.end(JSON.stringify({ Answer: [{ data: name === "malo.example.com" ? "0.0.0.0" : "93.184.216.34" }] }));
  });
  await new Promise<void>((ready) => dns.listen(8798, ready));
  disk = mkdtempSync(path.join(tmpdir(), "holi-qr-"));
  const wrangler = path.join(import.meta.dirname, "../node_modules/.bin/wrangler");
  execFileSync(wrangler, ["d1", "migrations", "apply", "holi-qr", "--local", "--persist-to", disk], { env: { ...process.env, CI: "1" } });
  const values = { LINK_ORIGIN: HOST, API_ORIGIN: HOST, SAFE_DNS: "http://localhost:8798/" };
  server = spawn(wrangler, ["dev", "--port", String(PORT), "--persist-to", disk, ...Object.entries(values).flatMap(([key, value]) => ["--var", `${key}:${value}`])], { detached: true });
  for (let tries = 0; tries < 200; tries++) {
    if (await fetch(`${HOST}/robots.txt`).then((reply) => reply.ok, () => false)) return;
    await new Promise((next) => setTimeout(next, 200));
  }
  throw new Error("The server did not start");
});
afterAll(() => {
  if (server?.pid) process.kill(-server.pid);
  dns?.close();
  rmSync(disk, { recursive: true, force: true });
});

let person = 0;
/** Someone with their own key and address, so the limits of one test do not reach another. */
function someone(key = newKey()) {
  const ip = `10.0.0.${++person}`;
  const call = async (method: string, route: string, body?: unknown, headers = {}) => {
    const reply = await fetch(`${HOST}/api/${route}`, {
      method,
      headers: { Origin: ORIGIN, Authorization: `Bearer ${key}`, "CF-Connecting-IP": ip, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: reply.status, body: reply.status === 403 && !reply.headers.get("content-type")?.includes("json") ? null : await reply.json() as any, headers: reply.headers };
  };
  return { key, call };
}
const open = (path: string, headers = {}) => fetch(`${HOST}/${path}`, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (X11)", "Accept-Language": "es-MX", ...headers } });

describe("editable codes", () => {
  it("creates one, sends people there, changes it and counts visits", async () => {
    const { call } = someone();
    const made = await call("POST", "links", { target: "https://example.com/menu", look: { name: "Menú" }, zone: "America/Mexico_City" });
    expect(made.status).toBe(200);
    const { id } = made.body;
    const first = await open(id.toLowerCase());
    expect([first.status, first.headers.get("location"), first.headers.get("cache-control")]).toEqual([302, "https://example.com/menu", "no-store"]);
    expect((await call("PATCH", `links/${id}`, { target: "https://example.org/", rules: { ios: "https://apps.apple.com/x" } })).body.look).toEqual({ name: "Menú" });
    expect((await open(id)).headers.get("location")).toBe("https://example.org/");
    expect((await open(id, { "User-Agent": PHONE })).headers.get("location")).toBe("https://apps.apple.com/x");
    await open(id, { "User-Agent": "WhatsApp/2.24" });
    await open(id, { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" });
    await new Promise((next) => setTimeout(next, 300));
    const { body } = await call("GET", `links/${id}/scans`);
    expect(body.days).toEqual([{ name: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), n: 3 }]);
    expect(body.devices).toEqual([{ name: "other", n: 2 }, { name: "ios", n: 1 }]);
    expect((await call("GET", "links")).body.links[0].total).toBe(3);
  });

  it("pauses, ends and deletes for good", async () => {
    const { call } = someone();
    const { id } = (await call("POST", "links", { target: "https://example.com" })).body;
    await call("PATCH", `links/${id}`, { state: "paused" });
    expect(await (await open(id)).text()).toContain("en pausa");
    await call("PATCH", `links/${id}`, { state: "on", rules: { until: "2020-01-01" } });
    expect((await open(id)).status).toBe(410);
    await call("PATCH", `links/${id}`, { rules: { until: "2999-01-01" } });
    expect((await open(id)).status).toBe(302);
    await call("DELETE", `links/${id}`);
    expect((await open(id)).status).toBe(410);
    expect((await call("GET", "links")).body.links).toEqual([]);
    expect((await call("PATCH", `links/${id}`, { state: "on" })).status).toBe(404);
  });

  it("keeps both changes when they come at the same time", async () => {
    const { call } = someone();
    const { id } = (await call("POST", "links", { target: "https://example.com", look: { name: "A" } })).body;
    await Promise.all([call("PATCH", `links/${id}`, { state: "paused" }), call("PATCH", `links/${id}`, { target: "https://example.org/" }), call("PATCH", `links/${id}`, { rules: { until: "2999-01-01" } })]);
    expect((await call("GET", `links/${id}`)).body).toMatchObject({ state: "paused", target: "https://example.org/", rules: { until: "2999-01-01" }, look: { name: "A" } });
  });

  it("refuses addresses that are not safe", async () => {
    const { call } = someone();
    const why = async (target: string) => (await call("POST", "links", { target })).body.error;
    expect(await why("javascript:alert(1)")).toBe("address");
    expect(await why("https://malo.example.com/x")).toBe("unsafe");
    expect(await why("https://banco.com@malo.com")).toBe("address");
    const { id } = (await call("POST", "links", { target: "https://example.com" })).body;
    expect((await call("PATCH", `links/${id}`, { rules: { android: "https://malo.example.com" } })).body.error).toBe("unsafe");
    expect((await call("PATCH", `links/${id}`, { page: { title: "x", links: [{ a: "x", b: "malo.example.com" }] } })).body.error).toBe("unsafe");
  });
});

describe("keys", () => {
  it("keeps everyone out of everyone else's codes", async () => {
    const [ana, luis] = [someone(), someone()];
    const { id } = (await ana.call("POST", "links", { target: "https://example.com" })).body;
    await luis.call("POST", "links", { target: "https://example.net" });
    for (const [method, route, body] of [["PATCH", "", { target: "https://evil.com" }], ["DELETE", ""], ["GET", "/scans"]] as const) {
      expect((await luis.call(method, `links/${id}${route}`, body)).status).toBe(404);
    }
    expect((await open(id)).headers.get("location")).toBe("https://example.com/");
    expect((await ana.call("GET", "links", undefined, { Authorization: "" })).status).toBe(401);
    expect((await ana.call("GET", "links", undefined, { Origin: "https://evil.com" })).status).toBe(403);
  });

  it("changes a key and joins two", async () => {
    const [ana, other] = [someone(), someone()];
    await ana.call("POST", "links", { target: "https://example.com/1" });
    await other.call("POST", "links", { target: "https://example.com/2" });
    const next = someone();
    expect((await ana.call("POST", "key", { key: other.key })).body.error).toBe("key");
    expect((await ana.call("POST", "key", { key: next.key })).status).toBe(200);
    expect((await ana.call("GET", "links")).body.error).toBe("retired");
    const joined = await next.call("POST", "join", { key: other.key });
    expect(joined.body.links).toHaveLength(2);
    expect((await next.call("POST", "join", { key: next.key })).body.links).toHaveLength(2);
    expect((await other.call("GET", "links")).body.error).toBe("retired");
  });

  it("never accepts again a key that was changed or joined", async () => {
    const [ana, next, other] = [someone(), someone(), someone()];
    await ana.call("POST", "links", { target: "https://example.com/1" });
    await other.call("POST", "links", { target: "https://example.com/2" });
    await ana.call("POST", "key", { key: next.key });
    await next.call("POST", "join", { key: other.key });
    for (const old of [ana, other]) {
      expect((await old.call("POST", "links", { target: "https://example.com" })).body.error).toBe("retired");
      expect((await next.call("POST", "key", { key: old.key })).body.error).toBe("key");
    }
    expect((await next.call("GET", "links")).body).toMatchObject({ known: true, links: [{}, {}] });
  });

  it("leaves no code without an owner when two keys join each other at once", async () => {
    const [ana, luis] = [someone(), someone()];
    await ana.call("POST", "links", { target: "https://example.com/1" });
    await luis.call("POST", "links", { target: "https://example.com/2" });
    await Promise.all([ana.call("POST", "join", { key: luis.key }), luis.call("POST", "join", { key: ana.key })]);
    const left = await Promise.all([ana, luis].map(async ({ call }) => (await call("GET", "links")).body.links?.length ?? 0));
    expect(left.sort()).toEqual([0, 2]);
  });

  it("gives one owner to two codes saved at once", async () => {
    const { call } = someone();
    await Promise.all([1, 2, 3].map((n) => call("POST", "links", { target: `https://example.com/${n}` })));
    expect((await call("GET", "links")).body.links).toHaveLength(3);
  });

  it("slows down whoever creates too many", async () => {
    const { call } = someone();
    const answers = await Promise.all(Array.from({ length: 14 }, () => call("POST", "links", { target: "nada" })));
    expect(answers.filter((answer) => answer.status === 429).length).toBeGreaterThanOrEqual(2);
  });
});

describe("pages", () => {
  const card = { kind: "card", lang: "es", title: "Ana <b>Torres", card: { tel: "+52 55 1234 5678", web: "example.com" } };
  it("shows a page, its contact and keeps search engines away unless asked", async () => {
    const { call } = someone();
    const { id } = (await call("POST", "links", { page: card })).body;
    const reply = await open(id);
    const html = await reply.text();
    expect(html).toContain("Ana &lt;b&gt;Torres");
    expect(html).toContain(`href="${HOST}/${id}.vcf"`);
    expect(reply.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(reply.headers.get("x-robots-tag")).toContain("noindex");
    const contact = await open(`${id}.vcf`);
    expect(contact.headers.get("content-type")).toContain("text/vcard");
    expect(await contact.text()).toContain("TEL:+525512345678");
    await call("PATCH", `links/${id}`, { page: { ...card, listed: true } });
    expect((await open(id)).headers.get("x-robots-tag")).toBeNull();
    expect((await call("PATCH", `links/${id}`, { page: { ...card, title: " " } })).body.error).toBe("title");
  });

  it("shows where a code goes and takes reports", async () => {
    const { call } = someone();
    const { id } = (await call("POST", "links", { target: "https://example.com/?a=1&b=2" })).body;
    expect(await (await open(`${id}+`)).text()).toContain("https://example.com/?a=1&amp;b=2");
    const reply = await fetch(`${HOST}/${id}/report`, { method: "POST", body: new URLSearchParams({ why: "Fraude" }), headers: { "Accept-Language": "es" } });
    expect(await reply.text()).toContain("Gracias por avisar");
    const many = await Promise.all(Array.from({ length: 14 }, () => fetch(`${HOST}/${id}/report`, { method: "POST", body: new URLSearchParams({ why: "Fraude" }) })));
    const refused = many.filter((answer) => answer.status === 429);
    expect(refused.length).toBeGreaterThan(0);
    expect(await refused[0].text()).toContain("We did not get your report");
  });

  it("explains what happened with codes that do not open", async () => {
    expect((await open("2222222")).status).toBe(404);
    expect(await (await open(SAMPLE_ID)).text()).toContain("muestra");
    expect(await (await open("nada", { "Accept-Language": "en-US" })).text()).toContain("does not exist");
    expect((await open("%E0%A4%A")).status).toBe(404);
    expect((await open("")).headers.get("location")).toBe(`${ORIGIN}/qr/`);
    expect((await open("_f/onest-latin.woff2")).status).toBe(200);
  });
});
