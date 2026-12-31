import { wav } from "./sound";
import { supertonic, type Speaker } from "./supertonic";
import { RATE } from "./voices";

export interface Ask {
  /** Answers carry it back. */
  key: string;
  text: string;
  lang: "es" | "en";
  voice: string;
  speed: number;
  /** Silence at the end, in seconds. */
  rest: number;
}
export type Trouble = "model" | "memory" | "write";
export type Reply =
  | { bytes: number; total: number }
  | { ready: true }
  | { key: string; sound: Blob; seconds: number }
  | { trouble: Trouble };

const tell = (reply: Reply) => (self as unknown as Worker).postMessage(reply);
let speaker: Promise<Speaker> | null = null;
let last = 0;

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    speaker ??= supertonic((bytes, total) => {
      if (bytes < total && performance.now() - last < 80) return;
      last = performance.now();
      tell({ bytes, total });
    }).then((ready) => {
      tell({ ready: true });
      return ready;
    });
    const talk = await speaker.catch((error) => {
      speaker = null;
      console.error(error);
      throw new Error(isMemory(error) ? "memory" : "model");
    });
    const sound = await talk.say(data.text, data.lang, data.voice, data.speed);
    const rest = Math.round(data.rest * RATE);
    tell({ key: data.key, sound: wav(sound, rest, RATE), seconds: (sound.length + rest) / RATE });
  } catch (error) {
    const known = error instanceof Error && error.message === "model";
    if (!known) console.error(error);
    tell({ trouble: known ? "model" : isMemory(error) ? "memory" : "write" });
  }
};
const isMemory = (error: unknown) => /memory|allocat|Array buffer/i.test(String(error));
