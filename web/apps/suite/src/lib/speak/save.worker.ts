import { AudioSample, AudioSampleSource, Output } from "mediabunny";
import { rate, readyAudio, SOUND } from "../video/convert";
import { partsTarget } from "../video/target";
import { header, HEADER } from "./sound";

export type Format = "mp3" | "m4a" | "wav";
export interface SaveAsk {
  sounds: Blob[];
  format: Format;
  title: string;
  rate: number;
}
export type SaveReply = { part: number } | { file: Blob } | { trouble: true };

async function save({ sounds, format, title, rate: speed }: SaveAsk, progress: (part: number) => void): Promise<Blob> {
  if (format === "wav") {
    const waves = sounds.map((sound) => sound.slice(HEADER));
    return new Blob([header(waves.reduce((sum, { size }) => sum + size, 0), speed), ...waves], { type: "audio/wav" });
  }
  const { codec, format: container } = SOUND[format];
  // Enough for one voice: a lower number starts to whistle.
  const bitrate = 96_000;
  await readyAudio(codec, bitrate, 1, speed);
  const { target, parts } = partsTarget();
  const output = new Output({ format: container(), target });
  const source = new AudioSampleSource({ codec, quality: rate(bitrate) });
  output.addAudioTrack(source);
  output.setMetadataTags({ title });
  await output.start();
  let at = 0;
  for (const [index, sound] of sounds.entries()) {
    const data = new Int16Array(await sound.slice(HEADER).arrayBuffer());
    const sample = new AudioSample({ data, format: "s16", numberOfChannels: 1, sampleRate: speed, timestamp: at / speed });
    await source.add(sample);
    sample.close();
    at += data.length;
    progress((index + 1) / sounds.length);
  }
  await output.finalize();
  return parts.blob(format === "mp3" ? "audio/mpeg" : "audio/mp4");
}

self.onmessage = async ({ data }: MessageEvent<SaveAsk>) => {
  const tell = (reply: SaveReply) => (self as unknown as Worker).postMessage(reply);
  try {
    tell({ file: await save(data, (part) => tell({ part })) });
  } catch (error) {
    console.error(error);
    tell({ trouble: true });
  }
};
