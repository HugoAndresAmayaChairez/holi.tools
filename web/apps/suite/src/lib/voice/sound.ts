import { AudioSampleSink } from "mediabunny";
import { openInput } from "../video/convert";
import { cutPoint, LONGEST, RATE, Resampler, silent } from "./plan";

export interface Piece {
  pcm: Float32Array<ArrayBuffer>;
  /** Seconds from the start of the file. */
  start: number;
  silent: boolean;
}

/** The sound of a file in pieces the model can hear, without ever holding all of it. */
export async function* pieces(file: Blob): AsyncGenerator<Piece> {
  const input = openInput(file);
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return;
    let resampler: Resampler | null = null;
    let hold = new Float32Array(LONGEST * 2);
    let filled = 0;
    // Sound that begins after the picture keeps its place.
    let begun = Math.max(0, await track.getFirstTimestamp());
    let wide = new Float32Array(0);
    let mixed = new Float32Array(0);

    const put = (data: Float32Array) => {
      if (filled + data.length > hold.length) {
        const more = new Float32Array((filled + data.length) * 2);
        more.set(hold.subarray(0, filled));
        hold = more;
      }
      hold.set(data, filled);
      filled += data.length;
    };
    const take = (size: number): Piece => {
      const pcm = hold.slice(0, size);
      hold.copyWithin(0, size, filled);
      filled -= size;
      const piece = { pcm, start: begun, silent: silent(pcm) };
      begun += size / RATE;
      return piece;
    };
    for await (const sample of new AudioSampleSink(track).samples()) {
      const length = sample.numberOfFrames;
      if (wide.length < length) {
        wide = new Float32Array(length);
        mixed = new Float32Array(length);
      }
      mixed.fill(0, 0, length);
      const channels = sample.numberOfChannels;
      for (let plane = 0; plane < channels; plane++) {
        sample.copyTo(wide, { planeIndex: plane, format: "f32-planar" });
        for (let i = 0; i < length; i++) mixed[i] += wide[i] / channels;
      }
      resampler ??= new Resampler(sample.sampleRate);
      sample.close();
      put(resampler.push(mixed.subarray(0, length)));
      while (filled > LONGEST) yield take(cutPoint(hold.subarray(0, filled)));
    }
    if (resampler) put(resampler.push(new Float32Array(0), true));
    while (filled > LONGEST) yield take(cutPoint(hold.subarray(0, filled)));
    if (filled > RATE / 10) yield take(filled);
  } finally {
    input.dispose();
  }
}
