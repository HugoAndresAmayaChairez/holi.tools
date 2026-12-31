import { linksOf, newId, readId, readKey, readPage, readRules, readTarget, toPublish } from "@holi/qr-live";
import { safe } from "./safe";
import { find, hash, pageOf, readZone, rulesOf, type LinkRow } from "./store";

/** Codes per key: far more than a person needs, few enough to stop a script. */
const MOST = 2000;
const MAX_BODY = 1_000_000;
const MAX_LOOK = 600_000;

/** An answer the editor knows how to explain. */
class Refusal extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}
type Body = Record<string, unknown>;

export async function api(request: Request, env: Env, path: string): Promise<Response> {
  const origin = request.headers.get("Origin") ?? "";
  if (!env.ORIGINS.split(",").includes(origin)) return new Response("Forbidden", { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
    "Cache-Control": "no-store",
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  return reply(request, env, path, request.headers.get("CF-Connecting-IP") ?? "local", headers);
}

/** `who` is what the limits count: an address for browsers, a key for assistants, which share theirs. */
export async function reply(request: Request, env: Env, path: string, who: string, headers: HeadersInit): Promise<Response> {
  try {
    return Response.json(await answer(request, env, path, who), { headers });
  } catch (error) {
    if (error instanceof Refusal) return Response.json({ error: error.code }, { status: error.status, headers });
    // The message alone: the request holds the key and private content.
    console.error(error instanceof Error ? error.message : "Unknown");
    return Response.json({ error: "server" }, { status: 500, headers });
  }
}

async function answer(request: Request, env: Env, path: string, who: string): Promise<unknown> {
  if (!(await env.CHANGES.limit({ key: who })).success) throw new Refusal(429, "busy");
  const key = readKey(request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "");
  if (!key) throw new Refusal(401, "key");
  const keyHash = await hash(key);
  const owner = await env.DB.prepare("SELECT id FROM owners WHERE key_hash = ?").bind(keyHash).first<string>("id");
  if (!owner && (await isRetired(env, keyHash))) throw new Refusal(401, "retired");
  const route = `${request.method} ${path}`;

  // `known` tells a key without codes from one we have never seen.
  if (route === "GET /api/links") return { links: owner ? await list(env, owner) : [], known: !!owner };
  if (route === "POST /api/links") {
    if (!(await env.CREATES.limit({ key: who })).success) throw new Refusal(429, "busy");
    return create(env, await read(request), owner, keyHash);
  }
  if (route === "POST /api/key") return changeKey(env, await read(request), owner, keyHash);
  if (route === "POST /api/join") return join(env, await read(request), owner, keyHash);

  const [, id, part = ""] = /^\/api\/links\/(\w+)(\/scans)?$/.exec(path) ?? [];
  const row = id && owner ? await find(env.DB, readId(id)) : null;
  // The same answer for a code that does not exist and one that is someone else's.
  if (!row || row.owner !== owner) throw new Refusal(404, "missing");
  if (request.method === "GET") return part ? scans(env, row) : view(row);
  if (request.method === "PATCH" && !part) return change(env, await read(request), row);
  if (request.method === "DELETE" && !part) {
    await env.DB.batch([
      env.DB.prepare("UPDATE links SET owner = NULL, state = 'gone', target = NULL, page = NULL, rules = '{}', look = '{}', zone = 'UTC', created = 0, updated = 0 WHERE id = ?").bind(row.id),
      env.DB.prepare("DELETE FROM scans WHERE link = ?").bind(row.id),
    ]);
    return {};
  }
  throw new Refusal(405, "method");
}

const isRetired = async (env: Env, keyHash: string) =>
  !!(await env.DB.prepare("SELECT 1 AS yes FROM retired WHERE key_hash = ?").bind(keyHash).first("yes"));

async function read(request: Request): Promise<Body> {
  const text = Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY ? "" : await request.text();
  if (text.length > MAX_BODY) throw new Refusal(413, "size");
  try {
    const body = JSON.parse(text);
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // Falls through to the same answer as any other body we cannot use.
  }
  throw new Refusal(400, "body");
}

const view = (row: LinkRow, total = 0) => ({
  id: row.id,
  state: row.state,
  target: row.target,
  page: pageOf(row),
  rules: rulesOf(row),
  look: JSON.parse(row.look),
  created: row.created,
  updated: row.updated,
  total,
});

async function list(env: Env, owner: string) {
  const { results } = await env.DB.prepare(
    "SELECT links.*, (SELECT SUM(n) FROM scans WHERE link = links.id) AS total FROM links WHERE owner = ? ORDER BY updated DESC",
  ).bind(owner).all<LinkRow & { total: number | null }>();
  return results.map((row) => view(row, row.total ?? 0));
}

/** The parts of a code that came in the body, checked and ready to store. */
async function parts(env: Env, body: Body): Promise<Partial<LinkRow>> {
  const made: Partial<LinkRow> = {};
  const addresses: string[] = [];
  if (body.page !== undefined) {
    const page = toPublish(readPage(body.page));
    if (!page.title.trim()) throw new Refusal(400, "title");
    made.page = JSON.stringify(page);
    made.target = null;
    addresses.push(...linksOf(page));
  } else if (body.target !== undefined) {
    const target = readTarget(body.target);
    if (!target) throw new Refusal(400, "address");
    made.target = target;
    made.page = null;
    addresses.push(target);
  }
  if (body.rules !== undefined) {
    const rules = readRules(body.rules);
    if (!rules) throw new Refusal(400, "rules");
    made.rules = JSON.stringify(rules);
    addresses.push(...[rules.ios, rules.android].filter((to) => to !== undefined));
  }
  // One short link behind another would go around in circles or hide where it ends.
  const own = new URL(env.LINK_ORIGIN).host;
  if (addresses.some((address) => new URL(address).host === own)) throw new Refusal(400, "loop");
  if (!(await safe(addresses, env.SAFE_DNS))) throw new Refusal(400, "unsafe");
  if (body.look !== undefined) {
    const look = JSON.stringify(body.look);
    if (!body.look || typeof body.look !== "object") throw new Refusal(400, "body");
    if (look.length > MAX_LOOK) throw new Refusal(413, "size");
    made.look = look;
  }
  if (body.zone !== undefined) made.zone = readZone(body.zone);
  return made;
}

async function create(env: Env, body: Body, owner: string | null, keyHash: string) {
  const made = await parts(env, body);
  if (!made.target && !made.page) throw new Refusal(400, "address");
  if (!owner) {
    // Two codes saved at once from a new browser must end up with one owner.
    await env.DB.prepare("INSERT INTO owners (id, key_hash, created) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM retired WHERE key_hash = ?2) ON CONFLICT (key_hash) DO NOTHING")
      .bind(crypto.randomUUID(), keyHash, Date.now())
      .run();
    owner = await env.DB.prepare("SELECT id FROM owners WHERE key_hash = ?").bind(keyHash).first<string>("id");
    if (!owner) throw new Refusal(401, "retired");
  }
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM links WHERE owner = ?").bind(owner).first<number>("n");
  if ((count ?? 0) >= MOST) throw new Refusal(403, "full");
  const now = Date.now();
  for (let tries = 0; tries < 5; tries++) {
    const row = await env.DB.prepare(
      // The owner may have been joined into another one a moment ago.
      "INSERT INTO links (id, owner, target, page, rules, look, zone, created, updated) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8 WHERE EXISTS (SELECT 1 FROM owners WHERE id = ?2) ON CONFLICT (id) DO NOTHING RETURNING *",
    )
      .bind(newId(), owner, made.target ?? null, made.page ?? null, made.rules ?? "{}", made.look ?? "{}", made.zone ?? "UTC", now)
      .first<LinkRow>();
    if (row) return view(row);
  }
  throw new Error("No free address");
}

async function change(env: Env, body: Body, row: LinkRow) {
  if (row.state === "blocked") throw new Refusal(403, "blocked");
  const next = await parts(env, body);
  if (body.state === "on" || body.state === "paused") next.state = body.state;
  // Only what came in this request, so a change made at the same time from another device stays.
  // The names of the columns come from the code above, never from the request.
  const columns = Object.keys(next) as (keyof LinkRow)[];
  // Holi may have blocked it while this was being checked.
  const saved = await env.DB.prepare(
    `UPDATE links SET ${[...columns, "updated"].map((column) => `${column} = ?`).join(", ")} WHERE id = ? AND owner = ? AND state != 'blocked' RETURNING *`,
  )
    .bind(...columns.map((column) => next[column] ?? null), Date.now(), row.id, row.owner)
    .first<LinkRow>();
  if (!saved) throw new Refusal(404, "missing");
  return view(saved);
}

async function scans(env: Env, row: LinkRow) {
  const sums = (column: "day" | "country" | "device", order: string, most: number) =>
    env.DB.prepare(`SELECT ${column} AS name, SUM(n) AS n FROM scans WHERE link = ? GROUP BY ${column} ORDER BY ${order} LIMIT ${most}`).bind(row.id);
  const [days, countries, devices] = await env.DB.batch<{ name: string; n: number }>([
    sums("day", "day DESC", 400),
    sums("country", "n DESC", 10),
    sums("device", "n DESC", 5),
  ]);
  return { days: days.results, countries: countries.results, devices: devices.results };
}

/** Swap a key that leaked. The old one stops working at once and for good. */
async function changeKey(env: Env, body: Body, owner: string | null, keyHash: string) {
  const next = readKey(String(body.key ?? ""));
  if (!next) throw new Refusal(400, "key");
  if (!owner) throw new Refusal(404, "missing");
  const [{ meta }] = await env.DB.batch([
    env.DB.prepare("UPDATE OR IGNORE owners SET key_hash = ?1 WHERE id = ?2 AND key_hash = ?3 AND NOT EXISTS (SELECT 1 FROM retired WHERE key_hash = ?1)")
      .bind(await hash(next), owner, keyHash),
    env.DB.prepare("INSERT OR IGNORE INTO retired (key_hash, at) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM owners WHERE key_hash = ?1)").bind(keyHash, Date.now()),
  ]);
  if (!meta.changes) throw new Refusal(400, "key");
  return {};
}

/** Bring the codes of another key, held by the same person, under this one. The other key is retired. */
async function join(env: Env, body: Body, owner: string | null, keyHash: string) {
  const other = await hash(readKey(String(body.key ?? "")));
  const from = await env.DB.prepare("SELECT id FROM owners WHERE key_hash = ?").bind(other).first<string>("id");
  if (!owner) throw new Refusal(404, "missing");
  if (from && other !== keyHash) {
    // Every step checks again: the other key may be joining this one at the same time.
    const [, removed] = await env.DB.batch([
      env.DB.prepare(
        "UPDATE links SET owner = ?1 WHERE owner = ?2 AND EXISTS (SELECT 1 FROM owners WHERE id = ?1) AND (SELECT COUNT(*) FROM links WHERE owner IN (?1, ?2)) <= ?3",
      ).bind(owner, from, MOST),
      env.DB.prepare("DELETE FROM owners WHERE id = ?2 AND EXISTS (SELECT 1 FROM owners WHERE id = ?1) AND NOT EXISTS (SELECT 1 FROM links WHERE owner = ?2)").bind(owner, from),
      env.DB.prepare("INSERT OR IGNORE INTO retired (key_hash, at) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM owners WHERE key_hash = ?1)").bind(other, Date.now()),
    ]);
    if (!removed.meta.changes) {
      if (await isRetired(env, keyHash)) throw new Refusal(401, "retired");
      if (!(await isRetired(env, other))) throw new Refusal(403, "full");
    }
  }
  return { links: await list(env, owner) };
}
