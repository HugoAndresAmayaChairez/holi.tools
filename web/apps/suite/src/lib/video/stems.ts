import start, { Splitter } from "@holi/wasm-stems";
import { AudioSample, AudioSampleSource, Conversion, NullTarget, Output, WavOutputFormat, type AudioSample as Sample } from "mediabunny";
import { inspect, MIME, openInput, rate, readyAudio, songTags, SOUND, VideoError, type Made, type Progress } from "./convert";
import { soundRate, span, weightOf, type AudioFormat, type Clip, type Settings, type Source } from "./plan";
import type { StemAsk, StemReply } from "./stem.worker";
import { partsTarget } from "./target";

/** The networks learned with sound at this rate. */
const RATE = 44_100;
/** Times in some files are rounded: only a larger step is a real hole. */
const SLACK = RATE / 100;
/** Both files together, to tell how much is left. They download once and stay in the browser's cache. */
const WEIGHT = 39_322_665;

class Guesser {
  private worker = new Worker(new URL("./stem.worker.ts", import.meta.url), { type: "module" });
  private wait: { done(guess: Float32Array): void; fail(error: Error): void } | null = null;
  ready: Promise<unknown>;

  constructor(model: string, got: (bytes: number) => void) {
    this.worker.onmessage = ({ data }: MessageEvent<StemReply>) => {
      if ("got" in data) got(data.got);
      else if ("error" in data) this.wait?.fail(new VideoError(data.error === "net" ? "net" : "write"));
      else this.wait?.done("guess" in data ? data.guess : new Float32Array(0));
    };
    this.worker.onerror = () => this.wait?.fail(new VideoError("write"));
    this.ready = this.ask({ model });
  }
  private ask(message: StemAsk, move: Transferable[] = []): Promise<Float32Array> {
    return new Promise((done, fail) => {
      this.wait = { done, fail };
      this.worker.postMessage(message, move);
    });
  }
  guess = (block: Float32Array) => this.ask({ block }, [block.buffer]);
  close = () => this.worker.terminate();
}

/** Voice, music or both, each in its own file. */
export async function makeStems(file: Blob, source: Source, clip: Clip, settings: Settings, ext: AudioFormat, progress: Progress): Promise<Made> {
  if (!source.audio) throw new VideoError("read");
  const { codec, format } = SOUND[ext];
  await readyAudio(codec);
  const got = [0, 0];
  const fetched = (which: number) => (bytes: number) => {
    got[which] = bytes;
    progress(Math.min(1, (got[0] + got[1]) / WEIGHT), true);
  };
  const guessers = [new Guesser("stem-voice-1.onnx", fetched(0)), new Guesser("stem-music-1.onnx", fetched(1))];
  const input = openInput(file);
  try {
    await Promise.all([start().catch(() => { throw new VideoError("net"); }), ...guessers.map((guesser) => guesser.ready)]);
    progress(0);
    const splitter = new Splitter();
    const { start: from, end, length } = span(clip, source.duration);
    const tags = source.video ? {} : songTags(await input.getMetadataTags());
    const wanted = settings.stems === "both" ? [0, 1] : [settings.stems === "music" ? 1 : 0];
    const outs = await Promise.all(wanted.map(async (which) => {
      const { target, parts } = partsTarget();
      const output = new Output({ format: format(weightOf(source, clip, settings)), target });
      const sound = new AudioSampleSource({ codec, ...(ext !== "wav" && { quality: rate(soundRate(source, settings)) }) });
      output.addAudioTrack(sound);
      output.setMetadataTags(tags);
      await output.start();
      return { which, output, sound, parts };
    }));

    let made = 0;
    const drain = async () => {
      for (;;) {
        const block = splitter.block();
        if (!block.length) return;
        const [voice, music] = await Promise.all([guessers[0].guess(block.slice()), guessers[1].guess(block)]);
        const all = splitter.split(voice, music);
        const each = all.length / 4;
        if (!each) continue;
        for (const { which, sound } of outs) {
          const sample = new AudioSample({ format: "f32-planar", sampleRate: RATE, numberOfChannels: 2, timestamp: made / RATE, data: all.slice(which * 2 * each, (which + 1) * 2 * each) });
          await sound.add(sample);
          sample.close();
        }
        made += each;
        progress(Math.min(1, made / RATE / length));
      }
    };

    // Reads, trims and resamples; its own output goes nowhere.
    let heard = 0;
    const quiet = async (hole: number) => {
      for (; hole > 0; hole -= RATE) {
        const none = new Float32Array(Math.min(hole, RATE));
        splitter.push(none, none);
        heard += none.length;
        await drain();
      }
    };
    const listen = async (sample: Sample) => {
      const late = Math.round(sample.timestamp * RATE) - heard;
      // Sound that begins after the picture, or a hole in it, stays as silence; what repeats is skipped.
      if (late > SLACK) await quiet(late);
      const from = late < -SLACK ? Math.min(-late, sample.numberOfFrames) : 0;
      if (from === sample.numberOfFrames) return sample;
      const sides = [0, 1].map((planeIndex) => {
        const side = new Float32Array(sample.numberOfFrames - from);
        sample.copyTo(side, { planeIndex, format: "f32-planar", frameOffset: from });
        return side;
      });
      heard += sample.numberOfFrames - from;
      splitter.push(sides[0], sides[1]);
      await drain();
      // An empty file cannot be closed, so the sound goes on to nowhere.
      return sample;
    };
    const reading = await Conversion.init({
      input,
      output: new Output({ format: new WavOutputFormat(), target: new NullTarget() }),
      tracks: "primary",
      video: { discard: true },
      audio: { codec: "pcm-s16", sampleRate: RATE, numberOfChannels: 2, forceTranscode: true, process: listen },
      // Without a start it would begin at the first sound, not with the picture.
      trim: { start: from, ...(end < source.duration - 0.01 && { end }) },
      showWarnings: false,
    });
    if (!reading.isValid || reading.discardedTracks.some(({ reason }) => reason !== "discarded_by_user")) throw new VideoError("read");
    await reading.execute();
    if (!heard) throw new VideoError("read");
    // Sound that ends before the picture is filled up, so every file lasts what was asked.
    await quiet(Math.round(length * RATE) - heard);
    splitter.close();
    await drain();
    if (!made) throw new VideoError("read");

    const blobs: Blob[] = [];
    for (const { output, parts } of outs) {
      await output.finalize();
      blobs.push(parts.blob(MIME[ext]));
    }
    return { blob: blobs[0], music: blobs[1], ext, duration: (await inspect(blobs[0])).duration, width: 0, height: 0, fits: true, copied: false };
  } finally {
    input.dispose();
    for (const guesser of guessers) guesser.close();
  }
}
