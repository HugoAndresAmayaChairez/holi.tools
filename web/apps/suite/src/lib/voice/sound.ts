import { AudioSampleSink, EncodedPacketSink, type InputAudioTrack } from "mediabunny";
import { openInput } from "../video/convert";
import { blend, cutPoint, Gaps, LONGEST, RATE, Resampler, silent } from "./plan";

export interface Piece {
  pcm: Float32Array<ArrayBuffer>;
  /** Seconds from the start of the file. */
  start: number;
  silent: boolean;
}

/**
 * Browsers decode sound back to back, so the holes of a paused recording are looked for in the file itself.
 * The answer says how many seconds are missing before the next bit of sound, given what has played without them.
 */
export function holes(track: InputAudioTrack): (played: number, next: number) => Promise<number> {
  const packets = new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true });
  const gaps = new Gaps();
  const found: { at: number; missing: number }[] = [];
  let read = false;
  return async (played, next) => {
    while (!read && gaps.reached <= played + next) {
      const { value: packet, done } = await packets.next();
      read = !packet || !!done;
      const hole = packet && gaps.next(packet.timestamp);
      if (hole) found.push(hole);
    }
    let missing = 0;
    while (found.length && found[0].at <= played + next / 2) missing += found.shift()!.missing;
    return missing;
  };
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
    const planes: Float32Array<ArrayBuffer>[] = [];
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
    const missing = holes(track);
    let played = 0;
    for await (const sample of new AudioSampleSink(track).samples()) {
      const { sampleRate: rate, numberOfFrames: length } = sample;
      resampler ??= new Resampler(rate);
      for (let left = Math.round((await missing(played, length / rate)) * rate); left > 0; left -= rate) {
        put(resampler.push(new Float32Array(Math.min(left, rate))));
        while (filled > LONGEST) yield take(cutPoint(hold.subarray(0, filled)));
      }
      if (mixed.length < length) mixed = new Float32Array(length);
      while (planes.length < sample.numberOfChannels) planes.push(new Float32Array(0));
      planes.length = sample.numberOfChannels;
      planes.forEach((plane, planeIndex) => {
        if (plane.length < length) plane = planes[planeIndex] = new Float32Array(length);
        sample.copyTo(plane, { planeIndex, format: "f32-planar" });
      });
      sample.close();
      blend(planes, length, mixed);
      put(resampler.push(mixed.subarray(0, length)));
      played += length / rate;
      while (filled > LONGEST) yield take(cutPoint(hold.subarray(0, filled)));
    }
    if (resampler) put(resampler.push(new Float32Array(0), true));
    while (filled > LONGEST) yield take(cutPoint(hold.subarray(0, filled)));
    if (filled > RATE / 10) yield take(filled);
  } finally {
    input.dispose();
  }
}
