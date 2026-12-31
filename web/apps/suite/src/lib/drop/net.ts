/**
 * Meeting the others. The relay only introduces devices: before any address is
 * exchanged, each pair proves it knows the password (crates/core/holi-room) and
 * agrees on keys that encrypt the introduction. Chat and files go directly.
 */
import init, { Handshake, type Keys } from "@holi/wasm-room";
import { DROP_TURN } from "../site";
import { hideCandidate, hideSdp } from "./ice";
import type { Channel } from "./session";

/** For example wss://rooms.holi.tools. */
const RELAY = ((import.meta.env.PUBLIC_DROP_RELAY as string | undefined) ?? "").replace(/\/$/, "");
const HTTP = RELAY.replace(/^ws/, "http");
const STUN: RTCIceServer = { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] };
/** Relay credentials last two hours; new ones are fetched before that. */
const FRESH = 100 * 60_000;
/** Wrong passwords accepted before we stop answering for a while. */
const MISSES = 10;
const REST = 10 * 60_000;

export type Why = "taken" | "missing" | "full" | "password" | "alone" | "slow" | "offline" | "hide";
export type End = "closed" | "expired" | "kicked";
export interface Ticket {
  code: string;
  /** Read each time, because the leader may change it. */
  password(): string;
  /** The leader's secret. */
  key?: string;
  /** Opens a new room that lasts this long. */
  minutes?: number;
  /** We were already in, so an empty room is no surprise. */
  again?: boolean;
  /** Everything goes through the relay, so nobody in the room learns our address. */
  hide?: boolean;
  /** People removed when we learned the password. Unknown for whoever has just been invited. */
  round?: number;
}
type Signal = { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };
/** An extra connection, for a screen. */
export interface Line {
  pc: RTCPeerConnection;
  offer(): void;
  hear(signal: Signal): void;
  close(): void;
}
export interface NetEvents {
  /** `since` is when that device came in, or when we did. */
  channel(channel: Channel, seat: number, connection: RTCPeerConnection, since: number): void;
  /** Someone was removed while we were cut off, and nobody told us the new password. */
  stale(): void;
  kicked(seat: number): void;
  lead(seat: number | null, key?: string): void;
  until(time: number): void;
  end(why: End): void;
}
export interface Net {
  readonly seat: number;
  /** How many had been removed when our password was chosen. */
  readonly round: number;
  /** False when the relay cannot be reached, so nobody was removed. */
  kick(seat: number): boolean;
  /** A new password arrived. */
  learn(round?: number): void;
  lead(seat: number): void;
  close(): void;
  leave(): void;
  line(say: (signal: Signal) => void): Line;
}

type Hand =
  | { k: "a" | "b"; m: string }
  | { k: "c" | "d"; p: string }
  | { k: "x"; slow?: boolean }
  | { k: "s"; d: string };
type Heard =
  | { t: "welcome"; you: number; people: number[]; lead: number | null; until: number; kicks?: number }
  | { t: "in"; id: number }
  | { t: "out"; id: number; kicked: boolean; kicks?: number }
  | { t: "from"; id: number; data: string }
  | { t: "lead"; id: number; key?: string }
  | { t: "no"; why: "taken" | "missing" | "full" };

const pack = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const unpack = (text: unknown): Uint8Array => Uint8Array.from(atob(String(text)), (one) => one.charCodeAt(0));

export async function isOpen(code: string): Promise<boolean | null> {
  if (!RELAY) return null;
  try {
    // POST because browsers leave the origin out of a GET to the same site, and the relay asks for it.
    const { status } = await fetch(`${HTTP}/room/${code}`, { method: "POST", signal: AbortSignal.timeout(8000) });
    return status === 204 ? true : status === 404 ? false : null;
  } catch {
    return null;
  }
}
async function turn(): Promise<RTCIceServer[]> {
  if (!DROP_TURN) return [];
  try {
    const reply = await fetch(`${HTTP}/turn`, { method: "POST", signal: AbortSignal.timeout(4000) });
    return reply.ok ? ((await reply.json()) as { iceServers: RTCIceServer[] }).iceServers : [];
  } catch {
    return [];
  }
}

/** One other device in the room, from the handshake to the open connection. */
class Link {
  hand: Handshake | null = null;
  keys: Keys | null = null;
  trusted = false;
  pc: RTCPeerConnection | null = null;
  channel: RTCDataChannel | null = null;
  tries = 0;
  readonly since = Date.now();
  timer = 0;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly id: number, readonly starts: boolean) {}

  /** Answers and addresses must be applied in the order they came. */
  then(job: () => Promise<unknown>): void {
    this.queue = this.queue.then(job).catch((error) => console.warn("drop", error));
  }
  reset(): void {
    clearTimeout(this.timer);
    this.hand?.free();
    this.keys?.free();
    this.hand = this.keys = null;
    this.trusted = false;
    this.pc?.close();
    this.pc = this.channel = null;
  }
}

export async function enter(ticket: Ticket, events: NetEvents): Promise<{ net: Net } | { why: Why }> {
  if (!RELAY) return { why: "offline" };
  const [, extra] = await Promise.all([init(), turn()]);
  const hide = !!ticket.hide;
  // Never fall back to a direct connection when the address must stay hidden.
  if (hide && !extra.length) return { why: "hide" };
  const configOf = (servers: RTCIceServer[]): RTCConfiguration =>
    hide ? { iceServers: servers, iceTransportPolicy: "relay" } : { iceServers: [STUN, ...servers] };
  let config = configOf(extra);
  const shown = (signal: Signal): Signal | null => {
    if (!hide) return signal;
    if (signal.sdp) return { sdp: { type: signal.sdp.type, sdp: hideSdp(signal.sdp.sdp ?? "") } };
    const candidate = hideCandidate(signal.ice?.candidate ?? "");
    return candidate ? { ice: { candidate, sdpMid: signal.ice!.sdpMid, sdpMLineIndex: signal.ice!.sdpMLineIndex } } : null;
  };
  const links = new Map<number, Link>();
  /** Every open connection, including those whose number in the room is old. */
  const pcs = new Set<RTCPeerConnection>();
  let misses: number[] = [];
  let socket: WebSocket;
  let seat = 0;
  let key = ticket.key;
  let inside = false;
  let over = false;
  let pulse = 0;
  const renew = window.setInterval(async () => {
    const servers = await turn();
    if (over || !servers.length) return;
    config = configOf(servers);
    for (const pc of pcs) pc.setConfiguration(config);
  }, FRESH);
  let waits = 0;
  let round = ticket.round;
  let kicks = 0;
  let warning = 0;
  /** With the old password we must not let anyone in: it may be who was removed. */
  const stale = () => (round ?? 0) < kicks;
  function count(now = 0) {
    kicks = Math.max(kicks, now);
    round ??= kicks;
    clearTimeout(warning);
    if (stale()) warning = window.setTimeout(() => !over && inside && stale() && events.stale(), 15_000);
  }

  let settle: (why: Why | null) => void = () => undefined;
  const entered = new Promise<Why | null>((resolve) => (settle = resolve));
  let refused = 0;

  const tell = (message: object) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const hand = (id: number, message: Hand) => tell({ t: "to", id, data: JSON.stringify(message) });

  // ---- Shaking hands. The newcomer starts, so it is the first to show it knows the password.

  function start(link: Link) {
    link.reset();
    if (stale()) return void (link.timer = window.setTimeout(() => !over && links.get(link.id) === link && start(link), 3000));
    link.hand = new Handshake(true, ticket.code, ticket.password(), seat, link.id);
    hand(link.id, { k: "a", m: pack(link.hand.message()) });
    link.timer = window.setTimeout(() => retry(link), 20_000);
  }
  function retry(link: Link) {
    if (over || !link.starts || links.get(link.id) !== link) return;
    link.reset();
    link.timer = window.setTimeout(() => start(link), Math.min(15_000, 700 * 2 ** link.tries++));
  }
  function no(slow: boolean) {
    refused++;
    if (slow) return settle("slow");
    // One device with an old password must not speak for everyone.
    if (refused >= links.size) settle("password");
    else setTimeout(() => settle("password"), 2000);
  }
  function trust(link: Link) {
    link.trusted = true;
    settle(null);
    const pc = (link.pc = new RTCPeerConnection(config));
    pcs.add(pc);
    // Both sides open the same numbered channel, so nothing else needs agreeing.
    const channel = (link.channel = pc.createDataChannel("holi-drop", { negotiated: true, id: 700 }));
    const seal = (signal: Signal) => {
      const value = shown(signal);
      if (value && link.pc === pc && link.keys) hand(link.id, { k: "s", d: pack(link.keys.seal(new TextEncoder().encode(JSON.stringify(value)))) });
    };
    pc.onicecandidate = ({ candidate }) => candidate && seal({ ice: candidate });
    pc.onconnectionstatechange = () => {
      if (link.pc !== pc) return;
      if (pc.connectionState === "connected") {
        clearTimeout(link.timer);
        link.tries = 0;
      }
      if (pc.connectionState === "failed") {
        channel.close();
        retry(link);
      }
    };
    channel.addEventListener("close", () => {
      pc.close();
      pcs.delete(pc);
      if (link.pc === pc) retry(link);
    });
    events.channel(channel, link.id, pc, link.since);
    if (link.starts)
      link.then(async () => {
        await pc.setLocalDescription();
        seal({ sdp: pc.localDescription! });
      });
    return seal;
  }
  const seals = new WeakMap<Link, (signal: Signal) => void>();
  function shake(id: number, data: string) {
    const message = JSON.parse(data) as Hand;
    let link = links.get(id);
    if (message.k === "a") {
      if (stale()) return;
      const now = Date.now();
      misses = misses.filter((time) => now - time < REST);
      if (misses.length >= MISSES) return hand(id, { k: "x", slow: true });
      if (link?.starts) return;
      link?.reset();
      links.set(id, (link = new Link(id, false)));
      const mine = new Handshake(false, ticket.code, ticket.password(), id, seat);
      const sent = pack(mine.message());
      link.keys = mine.finish(unpack(message.m)) ?? null;
      if (link.keys) hand(id, { k: "b", m: sent });
      return;
    }
    if (!link) return;
    if (message.k === "b" && link.starts && link.hand) {
      const mine = link.hand;
      link.hand = null;
      link.keys = mine.finish(unpack(message.m)) ?? null;
      if (link.keys) hand(id, { k: "c", p: pack(link.keys.proof()) });
    } else if (message.k === "c" && !link.starts && link.keys && !link.trusted) {
      if (link.keys.check(unpack(message.p))) {
        hand(id, { k: "d", p: pack(link.keys.proof()) });
        seals.set(link, trust(link));
      } else {
        misses.push(Date.now());
        link.reset();
        hand(id, { k: "x" });
      }
    } else if (message.k === "d" && link.starts && link.keys && !link.trusted) {
      if (link.keys.check(unpack(message.p))) seals.set(link, trust(link));
      else no(false);
    } else if (message.k === "x" && link.starts && !link.trusted) {
      link.reset();
      if (!inside) no(!!message.slow);
      else retry(link);
    } else if (message.k === "s" && link.trusted && link.keys && link.pc) {
      // Opened right away: they only open in the order they were sealed.
      const text = link.keys.open(unpack(message.d));
      if (!text) return;
      const { sdp, ice } = JSON.parse(new TextDecoder().decode(text)) as Signal;
      const { pc } = link;
      const seal = seals.get(link);
      link.then(async () => {
        if (sdp) {
          await pc.setRemoteDescription(sdp);
          if (sdp.type === "offer") {
            await pc.setLocalDescription();
            seal?.({ sdp: pc.localDescription! });
          }
        }
        if (ice) await pc.addIceCandidate(ice);
      });
    }
  }

  // ---- The relay

  function hear(message: Heard) {
    switch (message.t) {
      case "welcome": {
        seat = message.you;
        waits = 0;
        // Old numbers mean nothing now. Open connections stay until a new one replaces them.
        for (const link of links.values()) clearTimeout(link.timer);
        links.clear();
        count(message.kicks);
        events.until(message.until);
        events.lead(message.lead);
        for (const id of message.people) {
          const link = new Link(id, true);
          links.set(id, link);
          start(link);
        }
        if (!message.people.length) settle(ticket.minutes || ticket.again || key ? null : "alone");
        return;
      }
      case "out": {
        const link = links.get(message.id);
        count(message.kicks);
        if (message.kicked) {
          link?.reset();
          events.kicked(message.id);
        } else if (link && link.channel?.readyState !== "open") link.reset();
        else if (link) clearTimeout(link.timer);
        links.delete(message.id);
        return;
      }
      case "from":
        try {
          shake(message.id, message.data);
        } catch (error) {
          console.warn("drop", error);
        }
        return;
      case "lead":
        if (message.key) key = message.key;
        return events.lead(message.id, message.key);
      case "no":
        settle(message.why);
        if (inside && message.why === "missing") finish("closed");
    }
  }
  function finish(why: End) {
    if (over) return;
    stop();
    events.end(why);
  }
  function stop() {
    over = true;
    clearInterval(pulse);
    clearInterval(renew);
    clearTimeout(warning);
    socket.close();
    for (const link of links.values()) link.reset();
    links.clear();
    for (const pc of pcs) pc.close();
  }
  function connect() {
    const mine = (socket = new WebSocket(`${RELAY}/room/${ticket.code}`));
    let heard = Date.now();
    clearInterval(pulse);
    pulse = window.setInterval(() => {
      if (Date.now() - heard > 45_000) mine.close();
      else if (mine.readyState === WebSocket.OPEN) mine.send("ping");
    }, 20_000);
    mine.onopen = () => tell(ticket.minutes && !inside ? { t: "create", key, minutes: ticket.minutes } : { t: "join", key });
    mine.onmessage = ({ data }) => {
      heard = Date.now();
      if (data !== "pong" && mine === socket) hear(JSON.parse(String(data)) as Heard);
    };
    mine.onclose = ({ code }) => {
      if (over || mine !== socket) return;
      const ends: Record<number, End> = { 4001: "closed", 4002: "expired", 4003: "kicked" };
      if (ends[code]) return inside ? finish(ends[code]) : settle("missing");
      if (!inside) return settle("offline");
      // The connections between devices go on; the relay is only needed for whoever arrives.
      setTimeout(() => !over && connect(), Math.min(20_000, 600 * 2 ** waits++));
    };
  }
  connect();
  // Back from sleep or on another network: do not wait for the next beat.
  const wake = () => inside && !over && socket.close();
  addEventListener("online", wake);

  const why = await Promise.race([entered, new Promise<Why>((resolve) => setTimeout(() => resolve("offline"), 20_000))]);
  if (why) {
    stop();
    return { why };
  }
  inside = true;
  return {
    net: {
      get seat() {
        return seat;
      },
      get round() {
        return round ?? 0;
      },
      kick(id) {
        if (socket.readyState !== WebSocket.OPEN) return false;
        tell({ t: "kick", id });
        round = Math.max(round ?? 0, kicks) + 1;
        return true;
      },
      learn(now = kicks + 1) {
        round = Math.max(round ?? 0, now);
        count();
      },
      lead: (id) => tell({ t: "lead", id }),
      close: () => tell({ t: "close" }),
      leave() {
        removeEventListener("online", wake);
        stop();
      },
      line(say) {
        const pc = new RTCPeerConnection(config);
        pcs.add(pc);
        const tellThem = (signal: Signal) => {
          const value = shown(signal);
          if (value && pc.signalingState !== "closed") say(value);
        };
        pc.onicecandidate = ({ candidate }) => candidate && tellThem({ ice: candidate.toJSON() });
        // Answers and addresses must be applied in the order they came.
        let queue: Promise<unknown> = Promise.resolve();
        const then = (job: () => Promise<unknown>) =>
          (queue = queue.then(() => (pc.signalingState === "closed" ? undefined : job())).catch((error) => console.warn("drop", error)));
        const describe = async () => {
          await pc.setLocalDescription();
          const { type, sdp } = pc.localDescription!;
          tellThem({ sdp: { type, sdp } });
        };
        return {
          pc,
          offer: () => void then(describe),
          hear: ({ sdp, ice }) =>
            void then(async () => {
              if (sdp) {
                await pc.setRemoteDescription(sdp);
                if (sdp.type === "offer") await describe();
              }
              if (ice) await pc.addIceCandidate(ice);
            }),
          close() {
            pc.close();
            pcs.delete(pc);
          },
        };
      },
    },
  };
}

/** How the data really travels, from the connection itself. */
export async function routeOf(connection: RTCPeerConnection): Promise<"local" | "direct" | "relay" | undefined> {
  const stats = await connection.getStats().catch(() => null);
  if (!stats) return undefined;
  const all = new Map<string, Record<string, unknown>>();
  stats.forEach((item) => all.set(item.id, item));
  const items = [...all.values()];
  const chosen = items.find((item) => item.type === "transport" && item.selectedCandidatePairId)?.selectedCandidatePairId as string | undefined;
  const pair = (chosen && all.get(chosen)) || items.find((item) => item.type === "candidate-pair" && item.nominated && item.state === "succeeded");
  if (!pair) return undefined;
  const kinds = [all.get(pair.localCandidateId as string), all.get(pair.remoteCandidateId as string)].map((item) => item?.candidateType);
  if (kinds.includes("relay")) return "relay";
  return kinds.every((kind) => kind === "host" || kind === "prflx") ? "local" : "direct";
}
