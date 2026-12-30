/**
 * Finding the other device. A relay only introduces the two browsers; files go
 * over the direct connection. The code never reaches a relay: it derives both
 * the room's name and the key that encrypts the introductions.
 */
import type { Room as SomeRoom } from "@trystero-p2p/nostr";
import type { Channel } from "./session";

/** Our own relay, for example wss://drop.holi.tools. Empty: public relays only. */
const RELAY = (import.meta.env.PUBLIC_DROP_RELAY as string | undefined)?.replace(/\/$/, "") ?? "";
const APP = "tools.holi.drop";
/** Without a peer after this long, look for it on the public relays too. */
const PATIENCE = 8000;

export interface Room {
  leave(): void;
}
export interface RoomEvents {
  channel(channel: Channel, connection: RTCPeerConnection): void;
  /** The devices found each other but their networks refuse a direct connection. */
  blocked(): void;
  /** No relay could be reached. */
  offline(): void;
}

/** Slow on purpose: a relay that sees the room's name cannot work back to the code. */
export async function deriveRoom(code: string): Promise<{ name: string; key: string }> {
  const text = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", text.encode(code), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: text.encode(`${APP}/1`), iterations: 600_000 },
    base,
    256,
  );
  const hex = [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return { name: hex.slice(0, 32), key: hex.slice(32) };
}

async function turnServers(): Promise<RTCIceServer[]> {
  if (!RELAY) return [];
  try {
    const reply = await fetch(`${RELAY.replace(/^ws/, "http")}/turn`, { method: "POST", signal: AbortSignal.timeout(4000) });
    return reply.ok ? ((await reply.json()) as { iceServers: RTCIceServer[] }).iceServers : [];
  } catch {
    return [];
  }
}

export function enter(code: string, events: RoomEvents): Room {
  let left = false;
  let met = false;
  let timer = 0;
  const rooms: { leave(): Promise<void> }[] = [];

  void (async () => {
    const [room, turn] = await Promise.all([deriveRoom(code), turnServers()]);
    const join = async (own: boolean) => {
      const config = {
        appId: APP,
        password: room.key,
        rtcConfig: { iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }, ...turn] },
      };
      let joined: SomeRoom;
      if (own) {
        const { joinRoom } = await import("@trystero-p2p/ws-relay");
        if (left) return;
        joined = joinRoom({ ...config, relayConfig: { urls: [`${RELAY}/room/${room.name}`] } }, room.name);
      } else {
        const { joinRoom } = await import("@trystero-p2p/nostr");
        if (left) return;
        joined = joinRoom({ ...config, relayConfig: { redundancy: 6, warnOnRelayFailure: false } }, room.name);
      }
      rooms.push(joined);
      joined.onPeerJoin(({ peerId }) => {
        const { connection } = joined.getPeers()[peerId] ?? {};
        if (!connection) return;
        met = true;
        // Both sides open the same numbered channel, so no further negotiation is needed.
        events.channel(connection.createDataChannel("holi-drop", { negotiated: true, id: 700 }), connection);
      });
      joined.onError((error) => {
        if (error.code === "peer-connect-failed") events.blocked();
        if (error.code === "relay-failed" && !own) events.offline();
      });
    };
    if (!RELAY) return join(false);
    await join(true);
    timer = window.setTimeout(() => !met && !left && void join(false).catch(events.offline), PATIENCE);
  })().catch(events.offline);

  return {
    leave() {
      left = true;
      clearTimeout(timer);
      for (const room of rooms) void room.leave().catch(() => undefined);
    },
  };
}

export type Route = "local" | "direct" | "relay";
/** How the data really travels, from the connection itself. */
export async function routeOf(connection: RTCPeerConnection): Promise<Route | null> {
  const stats = await connection.getStats().catch(() => null);
  if (!stats) return null;
  const all = new Map<string, Record<string, unknown>>();
  stats.forEach((item) => all.set(item.id, item));
  const items = [...all.values()];
  const chosen = items.find((item) => item.type === "transport" && item.selectedCandidatePairId)?.selectedCandidatePairId as string | undefined;
  const pair = (chosen && all.get(chosen)) || items.find((item) => item.type === "candidate-pair" && item.nominated && item.state === "succeeded");
  if (!pair) return null;
  const kinds = [all.get(pair.localCandidateId as string), all.get(pair.remoteCandidateId as string)].map((item) => item?.candidateType);
  if (kinds.includes("relay")) return "relay";
  return kinds.every((kind) => kind === "host" || kind === "prflx") ? "local" : "direct";
}
