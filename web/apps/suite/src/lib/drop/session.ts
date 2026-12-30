/**
 * Sending and receiving over data channels. A peer outlives its connection: when
 * the network drops, the next channel to the same device picks up every
 * unfinished file from the last byte the receiver stored.
 */
import { FRAME, HEAD, makeFrame, newId, readFrame, readMessage, type Device, type Message } from "./protocol";
import { NoRoom, openSink, type Sink } from "./store";

export type State = "wait" | "run" | "pause" | "done" | "stop" | "full" | "bad";
export interface Transfer {
  id: string;
  way: "in" | "out";
  peer: Peer;
  name: string;
  size: number;
  type: string;
  state: State;
  /** Bytes the receiver has stored. */
  moved: number;
  /** Bytes per second over the last moments. */
  speed: number;
  blob?: Blob;
}
/** Messages about the room itself; files are handled here. */
export type Talk = Extract<Message, { t: "line" | "react" | "remove" | "have" | "get" | "typing" | "name" | "password" | "bye" | "show" | "watch" | "rtc" | "note" }>;
export interface Events {
  /** Came, came back or lost its connection. */
  peer(peer: Peer): void;
  transfer(transfer: Transfer): void;
  talk(peer: Peer, message: Talk): void;
}
/** The parts of RTCDataChannel used here, so tests can stand in for it. */
export type Channel = Pick<
  RTCDataChannel,
  "send" | "close" | "readyState" | "bufferedAmount" | "bufferedAmountLowThreshold" | "binaryType" | "addEventListener"
>;

const SLICE = 1024 * 1024;
const BUFFER = 4 * 1024 * 1024;
/** Sent but not yet stored by the other side. Keeps a slow disk from filling its memory. */
const WINDOW = 16 * 1024 * 1024;
const ACK_EVERY = 256 * 1024;
/** Messages kept for someone who is reconnecting. */
const OUTBOX = 300;
/** Only worth something now. Screens and notes are told again to whoever comes back. */
const BRIEF = new Set<Talk["t"]>(["typing", "show", "watch", "rtc", "note"]);

type Out = Transfer & { file: Blob; no: number; sent: number; ready: boolean };
type In = Transfer & { sink?: Sink; got: number; acked: number };

const isOver = (transfer: Transfer) => !["wait", "run", "pause"].includes(transfer.state);

export class Session {
  readonly peers = new Map<string, Peer>();
  /** What we said, for whoever was still connecting or had not arrived yet. */
  private said: { at: number; alone: boolean; message: Talk }[] = [];
  constructor(
    readonly self: Device,
    readonly events: Events,
    readonly open: typeof openSink = openSink,
  ) {}

  /** Introduce ourselves on a new channel and hand it to the peer it belongs to. `seat` is its number in the room and `since`, when it came in. */
  attach(channel: Channel, seat = 0, since = Infinity): void {
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = 1024 * 1024;
    let peer: Peer | null = null;
    const hello = (seen: boolean) => {
      if (channel.readyState === "open") channel.send(JSON.stringify({ t: "hello", device: this.self, seen } satisfies Message));
    };
    // The other side may not be listening yet, so repeat until it answers.
    const again = setInterval(() => hello(!!peer), 400);
    channel.addEventListener("open", () => hello(false));
    hello(false);
    channel.addEventListener("message", ({ data }: MessageEvent) => {
      if (typeof data !== "string") return void (data instanceof ArrayBuffer && peer?.uses(channel) && peer.frame(data));
      const message = readMessage(data);
      if (message?.t === "hello" && message.device.id === this.self.id) return channel.close();
      if (message?.t !== "hello") return void (message && peer?.hear(message));
      if (message.seen) clearInterval(again);
      else hello(true);
      if (peer) return;
      const known = this.peers.get(message.device.id);
      peer = known ?? new Peer(this, message.device);
      peer.device = message.device;
      peer.seat = seat;
      this.peers.set(message.device.id, peer);
      // It may have changed after our first greeting, before we knew they were there.
      peer.post({ t: "name", name: this.self.name });
      if (!known) for (const one of this.said) if (one.at >= since || one.alone) peer.post(one.message);
      peer.join(channel);
    });
    channel.addEventListener("close", () => {
      clearInterval(again);
      peer?.leave(channel);
    });
  }
  /** To everyone, including whoever is reconnecting. */
  tell(message: Talk): void {
    for (const peer of this.peers.values()) peer.post(message);
    if (message.t === "remove") this.said = this.said.filter(({ message: old }) => !("id" in old) || old.id !== message.id);
    if (!["line", "react", "remove", "password"].includes(message.t)) return;
    // A new password is for those already on their way in; later ones used it to enter.
    this.said.push({ at: Date.now(), alone: message.t !== "password" && !this.online.length, message });
    if (this.said.length > OUTBOX) this.said.shift();
  }
  get online(): Peer[] {
    return [...this.peers.values()].filter((peer) => peer.online);
  }
}

export class Peer {
  seat = 0;
  /** Files we asked this peer for. */
  private asked = new Set<string>();
  private outbox: Talk[] = [];
  private gone = false;
  private channels: Channel[] = [];
  private out = new Map<string, Out>();
  private in = new Map<string, In>();
  private numbers = new Map<number, In>();
  private count = 0;
  private pumping = false;
  private wake: (() => void) | null = null;
  private speeds = new Map<string, { at: number; moved: number }[]>();

  constructor(private session: Session, public device: Device) {}

  get online(): boolean {
    return this.channels.length > 0;
  }
  uses(channel: Channel): boolean {
    return this.channels[0] === channel;
  }
  /** The newest channel wins: the older one may be stuck on a network that no longer exists. */
  join(channel: Channel): void {
    channel.addEventListener("bufferedamountlow", () => this.nudge());
    for (const old of [...this.channels]) {
      this.leave(old);
      old.close();
    }
    this.gone = false;
    this.channels = [channel];
    for (const message of this.outbox.splice(0)) this.tell(message);
    this.resume();
    this.session.events.peer(this);
  }
  leave(channel: Channel): void {
    if (!this.uses(channel)) return;
    this.channels = [];
    for (const transfer of [...this.out.values(), ...this.in.values()]) {
      if (isOver(transfer)) continue;
      if ("ready" in transfer) transfer.ready = false;
      this.set(transfer, "pause");
    }
    this.nudge();
    this.session.events.peer(this);
  }
  /** Out for good: nothing is kept for them until they come back. */
  part(): void {
    this.gone = true;
    this.outbox = [];
    for (const channel of [...this.channels]) {
      this.leave(channel);
      channel.close();
    }
  }
  post(message: Talk): void {
    if (this.tell(message) || this.gone || BRIEF.has(message.t)) return;
    this.outbox.push(message);
    if (this.outbox.length > OUTBOX) this.outbox.shift();
  }

  /** Ask for a shared file. A failed one starts over. */
  get(id: string): void {
    const before = this.in.get(id);
    if (before && !isOver(before)) return;
    if (before) this.forget(before);
    this.asked.add(id);
    this.post({ t: "get", id });
  }
  send(id: string, name: string, file: Blob): void {
    const transfer: Out = {
      id, way: "out", peer: this, name, size: file.size, type: file.type, state: "wait",
      moved: 0, speed: 0, file, no: 0, sent: 0, ready: false,
    };
    this.out.set(transfer.id, transfer);
    this.set(transfer, this.online ? "wait" : "pause");
    this.offer(transfer);
  }
  find(id: string): Transfer | undefined {
    return this.in.get(id);
  }
  /** Stop asking for a file that has not started. */
  drop(id: string): void {
    this.asked.delete(id);
    const transfer = this.in.get(id);
    if (transfer) this.cancel(transfer);
    else this.tell({ t: "cancel", id });
  }
  /** Stop sending a file that was taken back. */
  revoke(id: string): void {
    const transfer = this.out.get(id);
    if (transfer) this.cancel(transfer);
  }
  cancel(transfer: Transfer): void {
    if (isOver(transfer)) return;
    this.tell({ t: "cancel", id: transfer.id });
    this.end(transfer, "stop");
  }
  /** Free the space of a received file the person no longer needs. */
  forget(transfer: Transfer): void {
    this.out.delete(transfer.id);
    const mine = this.in.get(transfer.id);
    if (mine) void mine.sink?.drop().catch(() => undefined);
    this.in.delete(transfer.id);
  }

  hear(message: Message): void {
    if (message.t === "offer") return void this.accept(message);
    if (message.t !== "want" && message.t !== "ack" && message.t !== "cancel") {
      if (message.t === "name") this.device.name = message.name;
      if (message.t !== "hello") this.session.events.talk(this, message);
      return;
    }
    const out = this.out.get(message.id);
    if (message.t === "cancel") {
      const transfer = out ?? this.in.get(message.id);
      if (transfer && !isOver(transfer)) this.end(transfer, message.why === "full" ? "full" : message.why ? "bad" : "stop");
      return;
    }
    if (!out || isOver(out) || message.offset > out.size) return;
    if (message.t === "want") {
      out.sent = message.offset;
      out.ready = true;
    } else if (message.offset > out.sent) return;
    this.moved(out, message.offset);
    if (message.t === "ack" && message.offset === out.size) this.end(out, "done");
    this.nudge();
    void this.pump();
  }

  frame(raw: ArrayBuffer): void {
    const frame = readFrame(raw);
    const transfer = frame ? this.numbers.get(frame.no) : undefined;
    if (!frame || !transfer?.sink || transfer.state !== "run" || frame.offset !== transfer.got) return;
    const end = frame.offset + frame.data.length;
    if (end > transfer.size) return void this.fail(transfer, new Error("size"));
    transfer.got = end;
    transfer.sink.write(frame.offset, frame.data).then(
      () => this.stored(transfer, end),
      (error) => this.fail(transfer, error),
    );
  }

  private tell(message: Message): boolean {
    const channel = this.channels[0];
    if (channel?.readyState !== "open") return false;
    channel.send(JSON.stringify(message));
    return true;
  }
  private resume(): void {
    for (const transfer of this.out.values()) if (!isOver(transfer)) this.offer(transfer);
  }
  private offer(transfer: Out): void {
    transfer.no = ++this.count;
    transfer.ready = false;
    const { id, no, name, size, type } = transfer;
    if (this.tell({ t: "offer", id, no, name, size, type })) this.set(transfer, "wait");
  }

  private async accept(offer: Extract<Message, { t: "offer" }>): Promise<void> {
    let transfer = this.in.get(offer.id);
    if (!transfer && !this.asked.has(offer.id)) return void this.tell({ t: "cancel", id: offer.id });
    if (transfer && (isOver(transfer) || transfer.size !== offer.size)) {
      // Finished here but the last word got lost: say it again.
      if (transfer.state === "done") {
        this.tell({ t: "want", id: offer.id, offset: transfer.size });
        this.tell({ t: "ack", id: offer.id, offset: transfer.size });
      } else this.tell({ t: "cancel", id: offer.id });
      return;
    }
    for (const [no, item] of this.numbers) if (item === transfer) this.numbers.delete(no);
    if (!transfer) {
      const { id, name, size, type } = offer;
      transfer = { id, way: "in", peer: this, name, size, type, state: "wait", moved: 0, speed: 0, got: 0, acked: 0 };
      this.in.set(id, transfer);
      this.set(transfer, "wait");
      try {
        // The key holds the sender, so no device can write into another's file.
        transfer.sink = await this.session.open(`${this.device.id}-${id}`, size);
      } catch (error) {
        return this.fail(transfer, error);
      }
      if (isOver(transfer)) return void transfer.sink.drop();
      transfer.got = transfer.moved = transfer.acked = transfer.sink.start;
    }
    if (!transfer.sink) return;
    this.numbers.set(offer.no, transfer);
    if (!this.tell({ t: "want", id: transfer.id, offset: transfer.got })) return;
    this.set(transfer, "run");
    if (transfer.moved === transfer.size) this.stored(transfer, transfer.size);
  }
  private stored(transfer: In, offset: number): void {
    if (isOver(transfer)) return;
    this.moved(transfer, offset);
    const whole = offset === transfer.size;
    if (!whole && offset - transfer.acked < ACK_EVERY) return;
    transfer.acked = offset;
    if (!whole) return void this.tell({ t: "ack", id: transfer.id, offset });
    transfer.sink!.finish(transfer.type).then(
      (blob) => {
        if (isOver(transfer)) return;
        transfer.blob = blob;
        this.end(transfer, "done");
        this.tell({ t: "ack", id: transfer.id, offset });
      },
      (error) => this.fail(transfer, error),
    );
  }
  private fail(transfer: Transfer, error: unknown): void {
    if (isOver(transfer)) return;
    const full = error instanceof NoRoom;
    this.tell({ t: "cancel", id: transfer.id, why: full ? "full" : "read" });
    this.end(transfer, full ? "full" : "bad");
  }
  private end(transfer: Transfer, state: State): void {
    if (state !== "done") void this.in.get(transfer.id)?.sink?.drop().catch(() => undefined);
    this.speeds.delete(transfer.id);
    this.set(transfer, state);
    this.nudge();
  }
  private set(transfer: Transfer, state: State): void {
    transfer.state = state;
    if (state !== "run") {
      transfer.speed = 0;
      this.speeds.delete(transfer.id);
    }
    this.session.events.transfer(transfer);
  }
  private moved(transfer: Transfer, offset: number): void {
    transfer.moved = offset;
    const now = performance.now();
    const marks = this.speeds.get(transfer.id) ?? [];
    marks.push({ at: now, moved: offset });
    while (marks.length > 2 && now - marks[0].at > 3000) marks.shift();
    this.speeds.set(transfer.id, marks);
    const time = now - marks[0].at;
    if (time > 200) transfer.speed = ((offset - marks[0].moved) / time) * 1000;
    this.session.events.transfer(transfer);
  }

  private nudge(): void {
    this.wake?.();
    this.wake = null;
  }
  private rest(): Promise<void> {
    return new Promise((resolve) => (this.wake = resolve));
  }
  /** One file at a time, in the order they were added. */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (;;) {
        const next = [...this.out.values()].find((item) => item.ready && !isOver(item) && item.sent < item.size);
        if (!next) break;
        try {
          await this.push(next);
        } catch (error) {
          // The file was moved, changed or deleted after being chosen.
          if (next.ready) this.fail(next, error);
        }
      }
    } finally {
      this.pumping = false;
    }
  }
  private async push(transfer: Out): Promise<void> {
    if (transfer.state !== "run") this.set(transfer, "run");
    const { no } = transfer;
    const live = () => transfer.ready && transfer.no === no && !isOver(transfer);
    while (live() && transfer.sent < transfer.size) {
      const from = transfer.sent;
      const slice = new Uint8Array(await transfer.file.slice(from, from + SLICE).arrayBuffer());
      if (!slice.length) throw new Error("read");
      for (let at = 0; at < slice.length; at += FRAME - HEAD) {
        while (live() && (this.channels[0].bufferedAmount > BUFFER || transfer.sent - transfer.moved > WINDOW)) await this.rest();
        // A resume may have moved the starting point while we waited.
        if (!live() || transfer.sent !== from + at) return;
        const part = slice.subarray(at, at + FRAME - HEAD);
        if (this.channels[0].readyState !== "open") return void (transfer.ready = false);
        this.channels[0].send(makeFrame(no, from + at, part));
        transfer.sent += part.length;
      }
    }
  }
}
