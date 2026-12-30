/**
 * Introduces the devices that use Holi Drop. Each room is one Durable Object
 * that passes short encrypted messages between its sockets and stores nothing.
 * It speaks the protocol of @trystero-p2p/ws-relay.
 */
import { DurableObject } from "cloudflare:workers";

interface Env {
  ROOMS: DurableObjectNamespace<Room>;
  BUDGET: DurableObjectNamespace<Budget>;
  LIMIT: RateLimit;
  ORIGINS: string;
  TURN_PER_DAY: string;
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
}

const MAX_SOCKETS = 8;
const MAX_TOPICS = 16;
const MAX_MESSAGE = 64 * 1024;
/** Messages a socket may send at once, and how many it earns back per second. */
const BURST = 200;
const REFILL = 20;
/** Long enough for a big file on a slow line. */
const TURN_SECONDS = 2 * 3600;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") ?? "";
    if (!env.ORIGINS.split(",").includes(origin)) return new Response("Forbidden", { status: 403 });
    const headers = { "Access-Control-Allow-Origin": origin, Vary: "Origin", "Cache-Control": "no-store" };
    const reply = (status: number) => new Response(null, { status, headers });
    const { success } = await env.LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "local" });
    if (!success) return reply(429);

    const room = /^\/room\/([0-9a-f]{32})$/.exec(url.pathname)?.[1];
    if (room) return request.headers.get("Upgrade") === "websocket" ? env.ROOMS.getByName(room).fetch(request) : reply(426);
    if (url.pathname !== "/turn") return reply(404);
    if (request.method !== "POST") return reply(405);
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return reply(503);
    if (!(await env.BUDGET.getByName("turn").take(Number(env.TURN_PER_DAY) || 0))) return reply(503);
    const made = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: TURN_SECONDS }),
    });
    if (!made.ok) return reply(502);
    return Response.json(await made.json(), { headers });
  },
} satisfies ExportedHandler<Env>;

interface Seat {
  topics: string[];
  tokens: number;
  at: number;
}

export class Room extends DurableObject<Env> {
  async fetch(): Promise<Response> {
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response("Full", { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    // Hibernation: an idle room costs nothing while its sockets stay open.
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ topics: [], tokens: BURST, at: Date.now() } satisfies Seat);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): void {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE) return socket.close(1009, "Too big");
    const seat = socket.deserializeAttachment() as Seat;
    const now = Date.now();
    seat.tokens = Math.min(BURST, seat.tokens + ((now - seat.at) / 1000) * REFILL) - 1;
    seat.at = now;
    if (seat.tokens < 0) return socket.close(1008, "Too fast");
    let message: { type?: unknown; topic?: unknown; payload?: unknown };
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    const topic = message?.topic;
    if (typeof topic !== "string" || !/^[\w-]{1,64}$/.test(topic)) return;
    if (message.type === "subscribe" && !seat.topics.includes(topic) && seat.topics.length < MAX_TOPICS) seat.topics.push(topic);
    if (message.type === "unsubscribe") seat.topics = seat.topics.filter((item) => item !== topic);
    socket.serializeAttachment(seat);
    if (message.type !== "publish") return;
    const out = JSON.stringify({ topic, payload: message.payload });
    for (const other of this.ctx.getWebSockets()) {
      if (other === socket || !(other.deserializeAttachment() as Seat).topics.includes(topic)) continue;
      try {
        other.send(out);
      } catch {
        // Closing: it will come back on its own.
      }
    }
  }
  webSocketClose(socket: WebSocket, code: number): void {
    socket.close(code === 1005 || code === 1006 ? 1000 : code);
  }
}

/** Counts how many TURN credentials were handed out today. */
export class Budget extends DurableObject<Env> {
  async take(most: number): Promise<boolean> {
    const today = new Date().toISOString().slice(0, 10);
    const { day, used } = (await this.ctx.storage.get<{ day: string; used: number }>("turn")) ?? { day: today, used: 0 };
    const count = day === today ? used : 0;
    if (count >= most) return false;
    await this.ctx.storage.put("turn", { day: today, used: count + 1 });
    return true;
  }
}
