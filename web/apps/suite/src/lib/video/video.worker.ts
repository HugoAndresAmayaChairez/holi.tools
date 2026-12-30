import { convert, filmstrip, inspect, loudness, VideoError, type Made, type Trouble } from "./convert";
import type { Clip, Settings, Source } from "./plan";

export type Ask =
  | { id: string; kind: "look"; file: File }
  | { id: string; kind: "make"; file: File; source: Source; clip: Clip; settings: Settings };
export type Reply =
  | { id: string; source: Source }
  | { id: string; strip: ImageBitmap; thumb: ImageBitmap }
  | { id: string; peaks: Float32Array }
  | { id: string; part: number; fetching?: boolean }
  | { id: string; made: Made }
  | { id: string; trouble: Trouble }
  | { id: string; seen: true };

const say = (reply: Reply, move: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, move);

async function look(id: string, file: File) {
  const source = await inspect(file);
  say({ id, source });
  // Drawings help to cut; the tool works without them.
  try {
    const film = await filmstrip(file, source, 24, 72);
    if (film) say({ id, ...film }, [film.strip, film.thumb]);
    const peaks = await loudness(file, source, 1200);
    if (peaks) say({ id, peaks }, [peaks.buffer]);
  } catch (error) {
    console.warn(error);
  }
  say({ id, seen: true });
}

self.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    if (data.kind === "look") return await look(data.id, data.file);
    let last = 0;
    const made = await convert(data.file, data.source, data.clip, data.settings, (part, fetching) => {
      if (performance.now() - last < 80) return;
      last = performance.now();
      say({ id: data.id, part, fetching });
    });
    say({ id: data.id, made });
  } catch (error) {
    if (!(error instanceof VideoError)) console.error(error);
    say({ id: data.id, trouble: error instanceof VideoError ? error.trouble : "write" });
  }
};
