import { inspect, VideoError, type Trouble } from "../video/convert";
import type { Source } from "../video/plan";
import { burn, type BurnJob } from "./burn";
import { convert } from "./convert";
import { sounds } from "./kinds";

export type VoiceTrouble = Exclude<Trouble, "net"> | "mute" | "model" | "memory" | "converter";
export type MediaAsk = { kind: "look"; file: File } | ({ kind: "burn" } & BurnJob);
export type MediaReply =
  /** `media` is the same recording in another format, when it had to be converted. */
  | { source: Source; mark: string; media?: File; soundOnly?: boolean }
  /** Bytes of the converter. */
  | { bytes: number; total: number }
  | { part: number }
  | { video: Blob; ext: string }
  | { trouble: VoiceTrouble };

class Stop extends Error {
  constructor(public trouble: VoiceTrouble) {
    super(trouble);
  }
}

/** A fingerprint of the beginning, middle and end: enough to know a file again. */
async function markOf(file: File): Promise<string> {
  const some = 1 << 16;
  const middle = Math.floor(file.size / 2);
  const bits = await new Blob([file.slice(0, some), file.slice(middle, middle + some), file.slice(-some)]).arrayBuffer();
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bits)).slice(0, 12), (value) => value.toString(16).padStart(2, "0")).join("");
}

/** At most a dozen messages per second. */
function calmly<T extends unknown[]>(say: (...args: T) => void): (...args: T) => void {
  let last = 0;
  return (...args) => {
    if (performance.now() - last < 80) return;
    last = performance.now();
    say(...args);
  };
}

async function look(file: File, say: (reply: MediaReply) => void): Promise<void> {
  const mark = await markOf(file);
  let trouble: VoiceTrouble = "open";
  try {
    const source = await inspect(file);
    // The sound inside an old MPEG video looks like a damaged MP3.
    const disguised = source.container === "mp3" && /\.(mpe?g|vob|dat)$/i.test(file.name);
    if (source.audio?.readable && !disguised) return say({ source, mark });
    if (!source.audio) throw new Stop("mute");
    trouble = "read";
  } catch (error) {
    if (!(error instanceof VideoError)) throw error;
  }
  if (!sounds(file)) throw new Stop(trouble);
  let made;
  try {
    made = await convert(file, calmly((bytes, total) => say({ bytes, total })), calmly((part) => say({ part })));
  } catch (error) {
    console.error(error);
    throw new Stop(/memory|allocat|Array buffer/i.test(String(error)) ? "memory" : "converter");
  }
  if (made === "mute") throw new Stop("mute");
  if (!made) throw new Stop(trouble);
  const source = await inspect(made.media);
  if (!source.audio?.readable) throw new Stop("read");
  say({ source, mark, ...made });
}

self.onmessage = async ({ data }: MessageEvent<MediaAsk & { job: number }>) => {
  const say = (reply: MediaReply) => (self as unknown as Worker).postMessage({ ...reply, job: data.job });
  try {
    if (data.kind === "look") await look(data.file, say);
    else say(await burn(data, calmly((part) => say({ part }))));
  } catch (error) {
    const known = error instanceof Stop || error instanceof VideoError;
    if (!known) console.error(error);
    say({ trouble: known && error.trouble !== "net" ? error.trouble : "write" });
  }
};
