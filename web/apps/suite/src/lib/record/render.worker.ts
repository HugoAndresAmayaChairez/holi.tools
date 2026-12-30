import {
  AudioSample, AudioSampleSource, BlobSource, BufferTarget, canEncodeAudio, CanvasSource, Conversion, EncodedPacketSink,
  EncodedVideoPacketSource, getFirstEncodableVideoCodec, Input, MP4, Mp3OutputFormat, Mp4OutputFormat, OGG, Output, Quality as Rate, StreamTarget, VideoSampleSink, WEBM,
  WavOutputFormat, WebMOutputFormat, type AudioCodec, type InputAudioTrack, type InputVideoTrack, type OutputFormat, type StreamTargetChunk, type VideoCodec, type VideoSample,
} from "mediabunny";
import { steady } from "../video/steady";
import { AUDIO_RATE, bubble, cover, fitSize, isAudio, kept, length, untouched, videoRate, type Edit, type Mode, type Range } from "./edit";
import { fade, Feed, RATE, soften, type Block } from "./sound";

export type Job =
  | { do: "tidy"; blob: Blob; name: string }
  | { do: "look"; screen: Blob | null; self: Blob | null; seconds: number; step: number }
  | { do: "export"; screen: Blob | null; self: Blob | null; edit: Edit; mode: Mode; fps: number; resized: boolean; name: string };
export type Note =
  | { is: "done"; blob?: Blob }
  | { is: "failed"; why: "codec" | "other" }
  | { is: "progress"; at: number }
  | { is: "size"; width: number; height: number }
  | { is: "thumb"; at: number; picture: ImageBitmap }
  | { is: "peaks"; from: number; loud: Float32Array; voice: boolean };

const tell = (note: Note, move: Transferable[] = []) => (postMessage as (note: Note, move: Transferable[]) => void)(note, move);
const open = (blob: Blob) => new Input({ source: new BlobSource(blob), formats: [MP4, WEBM, OGG] });
class CodecError extends Error {}

/* ---------- where files are written ---------- */
interface SyncHandle {
  write(data: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}
/** A file in the browser's private folder, or memory where there is none. */
async function place(name: string): Promise<{ target: StreamTarget | BufferTarget; blob(type: string): Promise<Blob> }> {
  try {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("holi-record", { create: true });
    const file = await folder.getFileHandle(name, { create: true });
    const handle = await (file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
    handle.truncate(0);
    const writable = new WritableStream<StreamTargetChunk>({
      write({ data, position }) {
        // A full disk writes less than asked for.
        if (handle.write(data, { at: position }) < data.byteLength) throw new Error("Disk full");
      },
      close() {
        handle.flush();
        handle.close();
      },
      abort() {
        handle.close();
      },
    });
    return {
      target: new StreamTarget(writable, { chunked: true, chunkSize: 4 << 20 }),
      blob: async (type) => {
        const done = await file.getFile();
        return done.slice(0, done.size, type);
      },
    };
  } catch {
    const target = new BufferTarget();
    return { target, blob: async (type) => new Blob([target.buffer!], { type }) };
  }
}

/* ---------- after recording: an orderly file that can be searched ---------- */
async function tidy(blob: Blob, name: string): Promise<void> {
  const input = open(blob);
  const webm = blob.type.includes("webm");
  const { target, blob: finish } = await place(name);
  const output = new Output({ format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: false }), target });
  const job = await Conversion.init({ input, output, showWarnings: false });
  if (!job.isValid || job.discardedTracks.length) throw new Error("Cannot copy");
  await job.execute();
  tell({ is: "done", blob: await finish(blob.type) });
}

/* ---------- reading ---------- */
/** Sound of a stretch, each block at its place in the recording even after a hole in it. */
async function* sound(track: InputAudioTrack, from: number, to: number): AsyncGenerator<Block> {
  for await (const sample of steady(track, from, to)) {
    const side = (planeIndex: number) => {
      const data = new Float32Array(sample.numberOfFrames);
      sample.copyTo(data, { planeIndex, format: "f32-planar" });
      return data;
    };
    const left = side(0);
    const block = { at: from + sample.timestamp, rate: sample.sampleRate, left, right: sample.numberOfChannels > 1 ? side(1) : left };
    sample.close();
    yield block;
  }
}

async function look(job: Extract<Job, { do: "look" }>): Promise<void> {
  const main = job.screen ?? job.self;
  const video = main && (await open(main).getPrimaryVideoTrack());
  if (video) {
    tell({ is: "size", width: video.displayWidth, height: video.displayHeight });
    const first = await video.getFirstTimestamp();
    const height = 96;
    const width = Math.max(1, Math.round((height * video.displayWidth) / video.displayHeight));
    const times = Array.from({ length: 12 }, (_, at) => Math.max(first, ((at + 0.5) / 12) * job.seconds));
    let at = 0;
    for await (const sample of new VideoSampleSink(video).samplesAtTimestamps(times)) {
      if (sample) {
        const canvas = new OffscreenCanvas(width, height);
        sample.draw(canvas.getContext("2d")!, 0, 0, width, height);
        sample.close();
        const picture = canvas.transferToImageBitmap();
        tell({ is: "thumb", at, picture }, [picture]);
      }
      at++;
    }
  }
  const total = Math.ceil(job.seconds / job.step);
  const chunk = Math.round(job.step * RATE);
  for (const [blob, voice] of [[job.screen, false], [job.self, true]] as const) {
    const track = blob && (await open(blob).getPrimaryAudioTrack());
    if (!track) continue;
    const feed = new Feed(sound(track, 0, job.seconds), 1);
    let loud = new Float32Array(Math.min(600, total));
    let from = 0;
    for (let at = 0; at < total; at++) {
      const left = new Float32Array(chunk);
      const right = new Float32Array(chunk);
      await feed.mix(left, right, at * job.step);
      let most = 0;
      for (let i = 0; i < chunk; i++) most = Math.max(most, Math.abs(left[i]), Math.abs(right[i]));
      loud[at - from] = most;
      if (at - from === loud.length - 1) {
        tell({ is: "peaks", from, loud, voice });
        from = at + 1;
        loud = new Float32Array(Math.min(600, total - from));
      }
    }
  }
  tell({ is: "done" });
}

/* ---------- export ---------- */
const FORMATS: Record<Edit["format"], { make(): OutputFormat; audio: AudioCodec; video: VideoCodec[]; type: string }> = {
  mp4: { make: () => new Mp4OutputFormat({ fastStart: false }), audio: "aac", video: ["avc"], type: "video/mp4" },
  webm: { make: () => new WebMOutputFormat(), audio: "opus", video: ["vp9", "vp8"], type: "video/webm" },
  mp3: { make: () => new Mp3OutputFormat(), audio: "mp3", video: [], type: "audio/mpeg" },
  m4a: { make: () => new Mp4OutputFormat({ fastStart: false }), audio: "aac", video: [], type: "audio/mp4" },
  wav: { make: () => new WavOutputFormat(), audio: "pcm-s16", video: [], type: "audio/wav" },
};

/** The mixed sound of every piece that stays, one piece after another. */
async function* mixed(tracks: [InputAudioTrack, number][], ranges: Range[]): AsyncGenerator<AudioSample> {
  let written = 0;
  let due = 0;
  for (const [from, to] of ranges) {
    due += to - from;
    // Counting from the total keeps many cuts from adding up to a delay.
    const total = Math.round(due * RATE) - written;
    const feeds = tracks.map(([track, gain]) => new Feed(sound(track, from, to), gain));
    for (let at = 0; at < total; at += 4800) {
      const size = Math.min(4800, total - at);
      const data = new Float32Array(size * 2);
      const sides = [data.subarray(0, size), data.subarray(size)];
      for (const feed of feeds) await feed.mix(sides[0], sides[1], from + at / RATE);
      soften(data);
      if (ranges.length > 1) for (const side of sides) fade(side, at, total);
      yield new AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: RATE, timestamp: written / RATE });
      written += size;
    }
  }
}

function* times(ranges: Range[], fps: number, first: number): Generator<number> {
  const total = Math.max(1, Math.round(length(ranges) * fps));
  let past = 0;
  let at = 0;
  for (let frame = 0; frame < total; frame++) {
    const time = frame / fps;
    while (at < ranges.length - 1 && time >= past + ranges[at][1] - ranges[at][0] - 1e-6) {
      past += ranges[at][1] - ranges[at][0];
      at++;
    }
    yield Math.max(first, ranges[at][0] + time - past);
  }
}

async function render(job: Extract<Job, { do: "export" }>): Promise<void> {
  const { edit, mode } = job;
  const format = FORMATS[edit.format];
  const ranges = kept(edit);
  const total = length(ranges);
  const screen = job.screen && open(job.screen);
  const self = job.self && open(job.self);
  const { target, blob } = await place(job.name);
  const output = new Output({ format: format.make(), target });

  const tracks: [InputAudioTrack, number][] = [];
  for (const [input, gain] of [[screen, edit.sound], [self, edit.voice]] as const) {
    const track = gain > 0 && (await input?.getPrimaryAudioTrack());
    if (track) tracks.push([track, gain]);
  }
  let audio: AudioSampleSource | undefined;
  if (tracks.length || isAudio(edit.format)) {
    const setup = { numberOfChannels: 2, sampleRate: RATE, quality: new Rate({ bitrate: AUDIO_RATE[edit.quality] }) };
    if (format.audio === "aac" && !(await canEncodeAudio("aac", setup))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();
    if (format.audio === "mp3" && !(await canEncodeAudio("mp3", setup))) (await import("@mediabunny/mp3-encoder")).registerMp3Encoder();
    audio = new AudioSampleSource({ codec: format.audio, ...(format.audio !== "pcm-s16" && { quality: setup.quality }) });
    output.addAudioTrack(audio);
  }

  const picture = isAudio(edit.format) ? null : ((await (screen ?? self)?.getPrimaryVideoTrack()) ?? null);
  const codec = await picture?.getCodec();
  const copy = !!picture && !!codec && format.video.includes(codec) && untouched(edit, mode, job.resized);
  let write: (() => AsyncGenerator<number>) | undefined;

  if (picture && copy) {
    const source = new EncodedVideoPacketSource(codec);
    output.addVideoTrack(source);
    const config = (await picture.getDecoderConfig()) ?? undefined;
    write = async function* () {
      let meta: { decoderConfig?: VideoDecoderConfig } | undefined = { decoderConfig: config };
      for await (const packet of new EncodedPacketSink(picture).packets()) {
        if (packet.timestamp >= edit.to) break;
        await source.add(packet, meta);
        meta = undefined;
        yield packet.timestamp;
      }
    };
  } else if (picture) {
    const over = mode === "both" && edit.cam.on ? await self?.getPrimaryVideoTrack() : null;
    const [width, height] = fitSize(picture.displayWidth, picture.displayHeight, edit.size);
    const bitrate = videoRate(width, height, job.fps, edit.quality);
    const quality = new Rate({ bitrate });
    const chosen = await getFirstEncodableVideoCodec(format.video, { width, height, quality });
    if (!chosen) throw new CodecError(`${edit.format} ${width}×${height}`);
    const canvas = new OffscreenCanvas(width, height);
    const pen = canvas.getContext("2d", { alpha: false })!;
    pen.imageSmoothingQuality = "high";
    const source = new CanvasSource(canvas, { codec: chosen, quality, keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: job.fps });
    const flip = mode === "camera" && edit.cam.mirror;
    write = async function* () {
      const frames = new VideoSampleSink(picture).samplesAtTimestamps(times(ranges, job.fps, await picture.getFirstTimestamp()));
      const faces = over && new VideoSampleSink(over).samplesAtTimestamps(times(ranges, job.fps, await over.getFirstTimestamp()));
      const last = Math.max(1, Math.round(total * job.fps)) - 1;
      let seen = "";
      let frame = 0;
      for await (const sample of frames) {
        const face: VideoSample | null = faces ? ((await faces.next()).value ?? null) : null;
        // A still screen repeats the same frame. Writing it once a second is enough.
        const now = `${sample?.timestamp} ${face?.timestamp}`;
        if (now !== seen || frame === last || frame % job.fps === 0) {
          pen.fillStyle = "#000";
          pen.fillRect(0, 0, width, height);
          if (sample) {
            const scale = Math.min(width / sample.displayWidth, height / sample.displayHeight);
            const [w, h] = [sample.displayWidth * scale, sample.displayHeight * scale];
            pen.save();
            if (flip) pen.setTransform(-1, 0, 0, 1, width, 0);
            sample.draw(pen, (width - w) / 2, (height - h) / 2, w, h);
            pen.restore();
          }
          if (face) {
            const box = bubble(edit.cam, width, height, face.displayWidth / face.displayHeight);
            pen.save();
            pen.beginPath();
            pen.roundRect(box.x, box.y, box.w, box.h, box.r);
            pen.clip();
            if (edit.cam.mirror) pen.setTransform(-1, 0, 0, 1, box.x * 2 + box.w, 0);
            face.draw(pen, ...cover(face.displayWidth, face.displayHeight, box.w / box.h), box.x, box.y, box.w, box.h);
            pen.restore();
          }
          await source.add(frame / job.fps, 1 / job.fps);
        }
        seen = now;
        sample?.close();
        face?.close();
        yield frame / job.fps;
        frame++;
      }
      await faces?.return(undefined);
    };
  }

  await output.start();
  const samples = audio ? mixed(tracks, ranges) : null;
  let heard = 0;
  let told = 0;
  const progress = (at: number) => {
    if (Date.now() - told < 120) return;
    told = Date.now();
    tell({ is: "progress", at: Math.min(1, at / total) });
  };
  /** Sound and picture advance together, so neither piles up in memory. */
  const hear = async (until: number) => {
    while (samples && heard < until) {
      const { value, done } = await samples.next();
      if (done) {
        heard = Infinity;
        return;
      }
      await audio!.add(value);
      heard = value.timestamp + value.duration;
      value.close();
      if (!write) progress(heard);
    }
  };
  if (write)
    for await (const at of write()) {
      await hear(at + 0.5);
      progress(at);
    }
  await hear(Infinity);
  await output.finalize();
  tell({ is: "done", blob: await blob(format.type) });
}

addEventListener("message", async ({ data }: MessageEvent<Job>) => {
  try {
    if (data.do === "tidy") await tidy(data.blob, data.name);
    else if (data.do === "look") await look(data);
    else await render(data);
  } catch (error) {
    console.error(error);
    tell({ is: "failed", why: error instanceof CodecError ? "codec" : "other" });
  }
});
