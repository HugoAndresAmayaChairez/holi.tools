/**
 * Sharing a screen. Each viewer gets a connection of its own, arranged over the
 * channel both devices already have, so files and chat are never disturbed.
 * Nothing is sent to someone who has not asked to watch.
 */
import { newId, type Message } from "./protocol";
import type { Line } from "./net";
import type { Peer, Talk } from "./session";

export type ScreenTalk = Extract<Message, { t: "show" | "watch" | "rtc" }>;
export const isScreenTalk = (message: Talk): message is ScreenTalk => message.t === "show" || message.t === "watch" || message.t === "rtc";
export const canShare = (): boolean => typeof navigator.mediaDevices?.getDisplayMedia === "function";

const PATIENCE = 15_000;
const TRIES = 4;
/** Sharp text matters more than smooth movement. */
const BITRATE = 4_000_000;

interface Call {
  id: string;
  peer: Peer;
  line: Line;
}
interface Watch {
  id: string;
  peer: Peer;
  line: Line | null;
  stream: MediaStream | null;
  tries: number;
  timer: number;
}
export class Screens {
  mine: { id: string; stream: MediaStream } | null = null;
  /** Who is sharing: device and screen. */
  readonly theirs = new Map<string, { peer: Peer; screen: string }>();
  watching: Watch | null = null;
  private calls = new Map<string, Call>();
  private over = false;

  constructor(
    private connect: (say: (message: { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }) => void) => Line,
    private peers: () => Iterable<Peer>,
    /** `lost` when a screen we were watching could not be recovered. */
    private changed: (lost?: boolean) => void,
  ) {}

  /** People watching our screen. */
  get viewers(): number {
    return new Set([...this.calls.values()].filter((call) => call.line.pc.connectionState === "connected").map((call) => call.peer)).size;
  }
  /** Rejects when the person changes their mind in the browser's own dialog. */
  async start(): Promise<void> {
    if (this.mine || this.over) return;
    const ask = (audio: boolean) => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 30 } }, audio });
    // Without a sound device the whole request fails: the picture alone will do.
    const stream = await ask(true).catch((error: DOMException) => {
      if (error.name !== "NotReadableError") throw error;
      return ask(false);
    });
    if (this.mine || this.over) return stream.getTracks().forEach((track) => track.stop());
    const [video] = stream.getVideoTracks();
    video.contentHint = "detail";
    // The browser has its own button to stop.
    video.addEventListener("ended", () => this.stop());
    this.mine = { id: newId(), stream };
    for (const peer of this.peers()) this.greet(peer);
    this.changed();
  }
  stop(): void {
    if (!this.mine) return;
    const { id, stream } = this.mine;
    this.mine = null;
    stream.getTracks().forEach((track) => track.stop());
    for (const call of [...this.calls.values()]) this.hang(call);
    for (const peer of this.peers()) peer.post({ t: "show", id, on: false });
    this.changed();
  }
  /** Someone came or came back. Also says no: after a reload they may still think we are sharing. */
  greet(peer: Peer): void {
    peer.post({ t: "show", id: this.mine?.id ?? newId(), on: !!this.mine });
  }
  gone(peer: Peer): void {
    for (const call of [...this.calls.values()]) if (call.peer === peer) this.hang(call);
    if (this.watching?.peer === peer) this.unwatch();
    this.theirs.delete(peer.device.id);
    this.changed();
  }
  watch(peer: Peer): void {
    this.unwatch();
    this.watching = { id: "", peer, line: null, stream: null, tries: 0, timer: 0 };
    this.ask();
  }
  unwatch(): void {
    const was = this.watching;
    if (!was) return;
    this.watching = null;
    clearTimeout(was.timer);
    was.line?.close();
    if (was.id) was.peer.post({ t: "watch", id: was.id, screen: was.id, on: false });
    this.changed();
  }
  end(): void {
    this.stop();
    this.unwatch();
    this.over = true;
    this.theirs.clear();
    this.changed();
  }

  hear(peer: Peer, message: ScreenTalk): void {
    if (this.over) return;
    if (message.t === "show") {
      const known = this.theirs.get(peer.device.id);
      if (message.on) {
        this.theirs.set(peer.device.id, { peer, screen: message.id });
        const now = this.watching;
        // They came back while we were watching.
        if (now?.peer === peer && (known?.screen !== message.id || !now.stream)) {
          now.tries = 0;
          this.ask();
        }
      } else if (known) {
        this.theirs.delete(peer.device.id);
        if (this.watching?.peer === peer) this.unwatch();
      }
      return this.changed();
    }
    if (message.t === "watch") {
      for (const call of [...this.calls.values()]) if (call.peer === peer) this.hang(call);
      if (message.on && this.mine?.id === message.screen) this.serve(peer, message.id);
      return this.changed();
    }
    const call = this.calls.get(message.id);
    if (call?.peer === peer) call.line.hear(message);
    else if (this.watching?.peer === peer && this.watching.id === message.id) this.watching.line?.hear(message);
  }

  private serve(peer: Peer, id: string): void {
    const line = this.connect((part) => peer.post({ t: "rtc", id, ...part }));
    const call: Call = { id, peer, line };
    this.calls.set(id, call);
    const { stream } = this.mine!;
    for (const track of stream.getTracks()) {
      const sender = line.pc.addTrack(track, stream);
      if (track.kind !== "video") continue;
      const settings = sender.getParameters();
      for (const encoding of settings.encodings ?? []) encoding.maxBitrate = BITRATE;
      void sender.setParameters(settings).catch(() => undefined);
    }
    line.pc.addEventListener("connectionstatechange", () => {
      // Whoever watches asks again if they still want it.
      if (line.pc.connectionState === "failed") this.hang(call);
      this.changed();
    });
    line.offer();
  }
  private hang(call: Call): void {
    this.calls.delete(call.id);
    call.line.close();
  }
  private ask(): void {
    const now = this.watching;
    if (!now) return;
    clearTimeout(now.timer);
    now.line?.close();
    now.line = now.stream = null;
    const there = this.theirs.get(now.peer.device.id);
    if (!there || now.tries++ >= TRIES) {
      this.unwatch();
      return this.changed(true);
    }
    const id = (now.id = newId());
    const line = (now.line = this.connect((part) => now.peer.post({ t: "rtc", id, ...part })));
    const mine = () => this.watching === now && now.id === id;
    line.pc.addEventListener("track", ({ streams }) => {
      if (!mine() || !streams[0]) return;
      now.stream = streams[0];
      this.changed();
    });
    line.pc.addEventListener("connectionstatechange", () => {
      if (!mine()) return;
      if (line.pc.connectionState === "connected") {
        clearTimeout(now.timer);
        now.tries = 0;
      } else if (line.pc.connectionState === "failed") this.ask();
    });
    now.timer = window.setTimeout(() => mine() && this.ask(), PATIENCE);
    now.peer.post({ t: "watch", id, screen: there.screen, on: true });
    this.changed();
  }
}
