import { inspect, VideoError, type Trouble } from "../video/convert";
import type { Source } from "../video/plan";
import { burn, type BurnJob } from "./burn";
import type { Engine, EngineId } from "./engine";
import { believable, type Word } from "./plan";
import { pieces } from "./sound";
import { whisper } from "./whisper";

export type VoiceTrouble = Exclude<Trouble, "net"> | "mute" | "model" | "memory";
export type Ask =
  | { kind: "look"; file: File }
  | { kind: "listen"; file: File; engine: EngineId; lang: string; duration: number }
  | ({ kind: "burn" } & BurnJob);
export type Reply =
  | { source: Source; mark: string }
  /** Bytes of the model, then seconds of sound. */
  | { stage: "model" | "open" }
  | { bytes: number; total: number }
  | { words: Word[]; heard: number; lang: string }
  | { part: number }
  | { done: true }
  | { video: Blob; ext: string }
  | { trouble: VoiceTrouble };

/** Every request has a number and its answers carry it. */
export type ForJob<T> = T & { job: number };
type Say = (reply: Reply) => void;

const ENGINES: Record<EngineId, () => Engine> = { fast: () => whisper("fast"), fine: () => whisper("fine") };
let ready: { id: EngineId; engine: Engine } | null = null;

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

async function listen({ file, engine: id, lang }: Extract<Ask, { kind: "listen" }>, say: Say) {
  if (ready?.id !== id) {
    say({ stage: "model" });
    const engine = ENGINES[id]();
    let last = 0;
    try {
      await engine.load((bytes, total) => {
        if (bytes === total) say({ stage: "open" });
        else if (performance.now() - last > 80) {
          last = performance.now();
          say({ bytes, total });
        }
      });
    } catch (error) {
      console.error(error);
      throw new Stop(/memory|allocat|Array buffer/i.test(String(error)) ? "memory" : "model");
    }
    ready = { id, engine };
  }
  for await (const { pcm, start, silent } of pieces(file)) {
    const heard = start + pcm.length / 16_000;
    if (silent) {
      say({ words: [], heard, lang });
      continue;
    }
    const said = await ready.engine.hear(pcm, lang);
    // The language of the first words is the language of the file.
    lang = said.lang;
    say({ words: believable(said.words).map((word) => ({ ...word, start: word.start + start, end: word.end + start })), heard, lang });
  }
  say({ done: true });
}

self.onmessage = async ({ data }: MessageEvent<ForJob<Ask>>) => {
  const say: Say = (reply) => (self as unknown as Worker).postMessage({ ...reply, job: data.job });
  try {
    if (data.kind === "look") {
      const source = await inspect(data.file);
      if (!source.audio) throw new Stop("mute");
      if (!source.audio.readable) throw new Stop("read");
      say({ source, mark: await markOf(data.file) });
    } else if (data.kind === "listen") await listen(data, say);
    else {
      let last = 0;
      say(await burn(data, (part) => {
        if (performance.now() - last < 80) return;
        last = performance.now();
        say({ part });
      }));
    }
  } catch (error) {
    const known = error instanceof Stop || error instanceof VideoError;
    if (!known) console.error(error);
    say({ trouble: known && error.trouble !== "net" ? error.trouble : "write" });
  }
};
