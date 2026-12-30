import type { Word } from "./plan";

/**
 * One way to turn speech into words. The rest of the tool knows only this, so
 * another model is a new file like `whisper.ts` and a line in `ENGINES`.
 */
export interface Engine {
  /** `progress` counts downloaded bytes. */
  load(progress: (done: number, total: number) => void): Promise<void>;
  /** Up to 29 seconds at 16 kHz. Times count from the start of the piece. */
  hear(pcm: Float32Array<ArrayBuffer>, lang: string): Promise<{ words: Word[]; lang: string }>;
}

export type EngineId = "fast" | "fine";
/** Bytes of the first download. */
export const WEIGHS: Record<EngineId, number> = { fast: 79_800_000, fine: 252_000_000 };

/** The languages people ask for the most, out of the 99 of the model. */
export const SPOKEN = ["es", "en", "pt", "fr", "it", "de", "ca", "gl", "nl", "pl", "ru", "uk", "tr", "ar", "hi", "zh", "ja", "ko"];
