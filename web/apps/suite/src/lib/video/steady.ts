import { AudioSample, AudioSampleSink, EncodedPacketSink, type InputAudioTrack } from "mediabunny";
import { Gaps } from "../voice/plan";

export interface Hole {
  start: number;
  end: number;
}
export interface Pauses {
  /** Where to begin decoding: a moment with enough sound before it, so no hole falls in between. */
  begin: number;
  holes: Hole[];
}
/** Sound needed before a moment to begin there: decoders warm up with a little of what came earlier. */
const WARM = 0.4;

/** The latest safe moment to begin at, given where the packets read start. */
export function safe(first: number, holes: Hole[], from: number): number | null {
  const starts = [first, ...holes.map((hole) => hole.end)];
  for (let at = starts.length - 1; at >= 0; at--) {
    const end = Math.min(from, holes[at]?.start ?? Infinity);
    if (end - starts[at] >= WARM) return end - 0.02;
  }
  return null;
}

/** Pauses of a recording, found in the times of its packets, up to a moment. */
export async function pauses(track: InputAudioTrack, from: number, to: number): Promise<Pauses> {
  const sink = new EncodedPacketSink(track);
  const fast = { metadataOnly: true };
  const near = from > 0 ? await sink.getPacket(from, fast) : null;
  for (const back of near ? [2 * WARM, 5, 60, Infinity] : [Infinity]) {
    let first = back < Infinity ? await sink.getPacket(near!.timestamp - back, fast) : null;
    // A few packets more, to know how long one lasts before looking for holes.
    for (let more = 0; first && more < 3; more++) first = await sink.getPacket(first.timestamp - 0.001, fast);
    const whole = !first;
    first ??= await sink.getFirstPacket(fast);
    if (!first) break;
    const gaps = new Gaps();
    const holes: Hole[] = [];
    let begin: number | null = whole ? -Infinity : null;
    for await (const packet of sink.packets(first, undefined, fast)) {
      const hole = gaps.next(packet.timestamp);
      if (hole) holes.push({ start: packet.timestamp - hole.missing, end: packet.timestamp });
      if (begin === null && packet.timestamp >= from) {
        begin = safe(first.timestamp, holes, from);
        if (begin === null) break;
      }
      if (packet.timestamp >= to) break;
    }
    begin ??= safe(first.timestamp, holes, from);
    if (begin !== null) return { begin, holes: holes.filter((hole) => hole.start > begin) };
  }
  return { begin: -Infinity, holes: [] };
}
export const paused = ({ holes }: Pauses, from: number, to: number) => holes.some((hole) => hole.end > from && hole.start < to);

/**
 * Sound between two moments, counted from the first. Browsers decode compressed sound back to back, so a
 * paused recording would lose its pauses and run ahead of the picture: here they come back as silence.
 */
export async function* steady(track: InputAudioTrack, from: number, to: number, known?: Pauses): AsyncGenerator<AudioSample, void> {
  const { begin, holes } = known ?? (await pauses(track, from, to));
  /** Time of the next sound in the file, then seconds already given. */
  let now: number | null = null;
  let clock = 0;
  let next = 0;
  let shape = { sampleRate: 48_000, numberOfChannels: 2 };
  function* quiet(until: number): Generator<AudioSample> {
    const { sampleRate, numberOfChannels } = shape;
    for (let left = Math.round((until - clock) * sampleRate); left > 0; left -= sampleRate) {
      const frames = Math.min(left, sampleRate);
      yield new AudioSample({ data: new Float32Array(frames * numberOfChannels), format: "f32", numberOfChannels, sampleRate, timestamp: clock });
      clock += frames / sampleRate;
    }
  }
  for await (const whole of new AudioSampleSink(track).samples(begin)) {
    const { sampleRate, numberOfChannels, duration } = whole;
    now ??= whole.timestamp;
    // The times of what is decoded cannot be trusted after a hole; how much has sounded can.
    while (next < holes.length && holes[next].start <= now + duration / 2) {
      now += holes[next].end - holes[next].start;
      next++;
    }
    const at: number = now;
    now += duration;
    const skip = Math.max(0, Math.round((from - at) * sampleRate));
    const stop = Math.min(whole.numberOfFrames, Math.round((to - at) * sampleRate));
    if (skip >= stop) {
      whole.close();
      if (at < to) continue;
      yield* quiet(to - from);
      return;
    }
    shape = { sampleRate, numberOfChannels };
    const sample = skip > 0 || stop < whole.numberOfFrames ? whole.trim(skip, stop) : whole;
    if (sample !== whole) whole.close();
    const place = Math.max(0, at - from);
    yield* quiet(place);
    sample.setTimestamp(place);
    clock = place + sample.duration;
    yield sample;
  }
}
