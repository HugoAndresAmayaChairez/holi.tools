import {
  ALL_FORMATS, AudioSampleSource, BlobSource, canEncodeAudio, canEncodeVideo, CanvasSink, Conversion, FlacOutputFormat, Input, MkvOutputFormat, MovOutputFormat,
  Mp3OutputFormat, Mp4OutputFormat, OggOutputFormat, Output, Quality, WavOutputFormat, WebMOutputFormat,
  type AudioCodec, type ConversionAudioOptions, type ConversionOptions, type ConversionVideoOptions, type InputVideoTrack, type MetadataTags, type OutputFormat, type VideoCodec,
} from "mediabunny";
import { formatOf, isAudio, mustEncode, planGif, planVideo, soundRate, span, weightOf, type AudioFormat, type Clip, type Settings, type Source } from "./plan";
import { paused, pauses, steady } from "./steady";
import { partsTarget } from "./target";

/** `open`: unreadable file. `read`: a track this browser cannot decode. `codec`: a format it cannot write. `net`: a part that did not download. */
export type Trouble = "open" | "read" | "codec" | "write" | "net";
export class VideoError extends Error {
  constructor(public trouble: Trouble) {
    super(trouble);
  }
}
export interface Made {
  blob: Blob;
  /** The other half when voice and music are both saved; `blob` is then the voice. */
  music?: Blob;
  ext: string;
  duration: number;
  width: number;
  height: number;
  fits: boolean;
  /** Nothing was encoded again, so nothing was lost. */
  copied: boolean;
}

export const openInput = (file: Blob) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });

const CONTAINERS: [name: RegExp, id: string][] = [
  [/quicktime|mov/i, "mov"], [/mp4/i, "mp4"], [/webm/i, "webm"], [/matroska|mkv/i, "mkv"], [/mp3/i, "mp3"], [/wav/i, "wav"], [/ogg/i, "ogg"], [/adts|aac/i, "aac"], [/flac/i, "flac"],
];

export async function inspect(file: Blob): Promise<Source> {
  const input = openInput(file);
  try {
    if (!(await input.canRead())) throw new VideoError("open");
    const name = (await input.getFormat()).name;
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video && !audio) throw new VideoError("open");
    const duration = await input.computeDuration();
    if (!(duration > 0)) throw new VideoError("open");
    const source: Source = { size: file.size, duration, container: CONTAINERS.find(([kind]) => kind.test(name))?.[1] ?? "mp4" };
    if (audio) {
      const stats = await audio.computePacketStats(200);
      source.audio = { codec: await audio.getCodec(), bitrate: stats.averageBitrate, readable: await audio.canDecode(), rate: await audio.getSampleRate(), channels: await audio.getNumberOfChannels() };
    }
    if (video) {
      const stats = await video.computePacketStats(200);
      source.video = {
        width: await video.getDisplayWidth(),
        height: await video.getDisplayHeight(),
        fps: stats.averagePacketRate,
        codec: await video.getCodec(),
        bitrate: Math.max(0, (file.size * 8) / duration - (source.audio?.bitrate ?? 0)),
        readable: await video.canDecode(),
        hdr: await video.hasHighDynamicRange(),
      };
    }
    return source;
  } catch (error) {
    throw error instanceof VideoError ? error : new VideoError("open");
  } finally {
    input.dispose();
  }
}

/** Small frames spread over the whole video, side by side. */
export async function filmstrip(file: Blob, source: Source, count: number, height: number): Promise<{ strip: ImageBitmap; thumb: ImageBitmap } | null> {
  if (!source.video?.readable) return null;
  const input = openInput(file);
  try {
    const track = (await input.getPrimaryVideoTrack())!;
    const width = Math.max(1, Math.round((height * source.video.width) / source.video.height));
    const strip = new OffscreenCanvas(width * count, height);
    const pen = strip.getContext("2d")!;
    const first = await track.getFirstTimestamp();
    const times = Array.from({ length: count }, (_, at) => Math.max(first, ((at + 0.5) / count) * source.duration));
    let at = 0;
    let thumb: ImageBitmap | null = null;
    for await (const frame of new CanvasSink(track, { width, height, fit: "fill", poolSize: 2 }).canvasesAtTimestamps(times)) {
      if (frame) {
        pen.drawImage(frame.canvas, at * width, 0);
        // The very first frame is often black.
        if (!thumb && at >= Math.min(2, count - 1)) thumb = await createImageBitmap(frame.canvas);
      }
      at++;
    }
    return { strip: strip.transferToImageBitmap(), thumb: thumb ?? (await createImageBitmap(new OffscreenCanvas(1, 1))) };
  } finally {
    input.dispose();
  }
}

/** Loudest moment of each slice of the recording, from 0 to 1. */
export async function loudness(file: Blob, source: Source, count: number): Promise<Float32Array | null> {
  // Hours of sound would keep the device busy only to draw a line.
  if (!source.audio?.readable || source.duration > 45 * 60) return null;
  const input = openInput(file);
  try {
    const peaks = new Float32Array(count);
    let data = new Float32Array(0);
    for await (const sample of steady((await input.getPrimaryAudioTrack())!, 0, Infinity)) {
      const length = sample.numberOfFrames;
      if (data.length < length) data = new Float32Array(length);
      sample.copyTo(data, { planeIndex: 0, format: "f32-planar" });
      const { timestamp, sampleRate } = sample;
      sample.close();
      for (let i = 0; i < length; i += 4) {
        const at = Math.floor(((timestamp + i / sampleRate) / source.duration) * count);
        if (at >= 0 && at < count) peaks[at] = Math.max(peaks[at], Math.abs(data[i]));
      }
    }
    const top = peaks.reduce((most, value) => Math.max(most, value), 0.05);
    return peaks.map((value) => value / top);
  } finally {
    input.dispose();
  }
}

/* ---------- encoders this browser lacks ---------- */
/** Asks for the exact sound: Chrome on Windows writes AAC, but not under 96 kbps. */
export async function readyAudio(codec: AudioCodec, bitrate?: number, numberOfChannels = 2, sampleRate = 48_000): Promise<void> {
  const setup = { numberOfChannels, sampleRate, ...(bitrate && { quality: rate(bitrate) }) };
  if (await canEncodeAudio(codec, setup)) return;
  if (codec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  else if (codec === "mp3") (await import("@mediabunny/mp3-encoder")).registerMp3Encoder();
  if (!(await canEncodeAudio(codec, setup))) throw new VideoError("codec");
}
export const rate = (bitrate: number) => new Quality({ bitrate });

export const SOUND: Record<AudioFormat, { codec: AudioCodec; format: (about?: number) => OutputFormat }> = {
  mp3: { codec: "mp3", format: () => new Mp3OutputFormat() },
  m4a: { codec: "aac", format: (about = 0) => new Mp4OutputFormat({ fastStart: about < 100e6 ? "in-memory" : false }) },
  wav: { codec: "pcm-s16", format: () => new WavOutputFormat() },
  ogg: { codec: "opus", format: () => new OggOutputFormat() },
};
export const MIME: Record<string, string> = {
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska", gif: "image/gif",
  flac: "audio/flac", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg",
};
/** Names of the camera, the place and the software stay out; what names a song stays in. */
export const songTags = ({ title, artist, album, albumArtist, trackNumber, genre, images }: MetadataTags): MetadataTags => ({ title, artist, album, albumArtist, trackNumber, genre, images });

/** `fetching`: still downloading what this job needs. */
export type Progress = (part: number, fetching?: boolean) => void;

async function run(
  file: Blob, source: Source, clip: Clip, format: OutputFormat, ext: string,
  tracks: { video?: ConversionVideoOptions; audio?: ConversionAudioOptions; copy?: ConversionOptions["copy"]; tracks?: "all" }, progress: Progress,
): Promise<Blob> {
  const input = openInput(file);
  try {
    const { target, parts } = partsTarget();
    const { start, end } = span(clip, source.duration);
    const output = new Output({ format, target });
    const until = end < source.duration - 0.01 ? end : undefined;
    // New sound for a recording with pauses is laid down piece by piece; anything else goes the direct way.
    const { audio: ear } = tracks;
    const track = ear && !ear.discard && (ear.quality || ext === "wav") && (await input.getPrimaryAudioTrack());
    const known = track && (await track.canDecode()) && (await pauses(track, start, until ?? Infinity));
    if (track && known && paused(known, start, until ?? Infinity)) {
      const picture = tracks.video?.discard || !source.video ? null : await Conversion.init({
        input, output, tracks: "primary", composable: true, video: tracks.video, audio: { discard: true },
        trim: { start, ...(until && { end: until }) }, showWarnings: false,
      });
      const lost = picture?.discardedTracks.find(({ reason }) => reason !== "discarded_by_user");
      if (lost) throw new VideoError(/source_codec/.test(lost.reason) ? "read" : "codec");
      const shape = { numberOfChannels: ear.numberOfChannels ?? (await track.getNumberOfChannels()), sampleRate: await track.getSampleRate() };
      const common = await canEncodeAudio(ear.codec!, { ...shape, quality: ear.quality });
      const sound = new AudioSampleSource({ codec: ear.codec!, quality: ear.quality, transform: common ? shape : { numberOfChannels: 2, sampleRate: 48_000 } });
      output.addAudioTrack(sound);
      output.setMetadataTags(source.video ? {} : songTags(await input.getMetadataTags()));
      await output.start();
      if (picture) picture.onProgress = (part) => progress(part);
      const lay = async () => {
        for await (const sample of steady(track, start, until ?? Infinity, known)) {
          await sound.add(sample);
          if (!picture) progress(Math.min(1, sample.timestamp / (end - start)));
          sample.close();
        }
        sound.close();
      };
      await Promise.all([picture?.execute(), lay()]);
      await output.finalize();
      return parts.blob(MIME[ext]);
    }
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      ...tracks,
      trim: { ...(start > 0 && { start }), ...(until && { end: until }) },
      tags: source.video ? () => ({}) : songTags,
      showWarnings: false,
    });
    const lost = conversion.discardedTracks.find(({ reason }) => reason !== "discarded_by_user");
    if (lost) throw new VideoError(/source_codec/.test(lost.reason) ? "read" : "codec");
    if (!conversion.isValid) throw new VideoError("write");
    conversion.onProgress = (part) => progress(part);
    await conversion.execute();
    return parts.blob(MIME[ext]);
  } finally {
    input.dispose();
  }
}

/** Any start is fine as long as nothing is encoded again. */
const COPY = { mode: "forced", shiftTolerance: Infinity } as const;

/** Frames in HDR would look washed out in formats made for ordinary screens. */
function flatten(width: number, height: number): NonNullable<ConversionVideoOptions["process"]> {
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext("2d", { alpha: false })!;
  return (sample) => {
    sample.draw(pen, 0, 0, width, height);
    return canvas;
  };
}

async function makeVideo(file: Blob, source: Source, clip: Clip, settings: Settings, progress: Progress): Promise<Made> {
  const plan = planVideo(source, clip, settings);
  const webm = settings.format === "webm";
  const ext = webm ? "webm" : "mp4";
  // Playback can begin before the download ends; huge files skip it to save memory.
  const container = () => (webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: plan.about < 300e6 ? "in-memory" : false }));
  const limit = settings.aim === "weight" ? settings.weight * 1e6 : Infinity;
  const seal = async (blob: Blob, copied: boolean, fits = true): Promise<Made> => {
    const made = await inspect(blob);
    return { blob, ext, duration: made.duration, width: made.video?.width ?? 0, height: made.video?.height ?? 0, fits, copied };
  };
  const mute = clip.mute || !source.audio;
  if (plan.copy) {
    try {
      const blob = await run(file, source, clip, container(), ext, { copy: COPY, audio: { discard: mute } }, progress);
      if (blob.size <= limit) return await seal(blob, true);
    } catch (error) {
      if (!(error instanceof VideoError)) throw error;
    }
  }
  const { from, size } = plan;
  const box = { ...size, frameRate: settings.fps ? plan.fps : undefined };
  const options: VideoCodec[] = webm ? ["vp9", "vp8"] : ["avc"];
  let codec: VideoCodec | undefined;
  for (const option of options) if (!codec && (await canEncodeVideo(option, { ...size, quality: rate(plan.video) }))) codec = option;
  if (!codec) throw new VideoError("codec");

  let audio: ConversionAudioOptions = { discard: true };
  let ear = plan.audio;
  if (!mute) {
    const wanted: AudioCodec = webm ? "opus" : "aac";
    // Copy the sound when it is already right, and when this browser cannot encode it.
    if (source.audio!.codec === wanted && (source.audio!.bitrate <= plan.audio * 1.15 || !source.audio!.readable)) {
      audio = { codec: wanted };
      ear = source.audio!.bitrate;
    } else {
      await readyAudio(wanted, plan.audio);
      audio = { codec: wanted, numberOfChannels: 2, quality: rate(plan.audio) };
    }
  }
  const { length } = span(clip, source.duration);
  let bits = plan.video - Math.max(0, ear - plan.audio);
  for (let round = 0; ; round++) {
    const blob = await run(file, source, clip, container(), ext, {
      video: {
        codec, ...box, fit: "fill", rotate: (clip.turn * 90) as 0 | 90 | 180 | 270, flip: clip.mirror, allowTransformationMetadata: false,
        crop: { left: from.x, top: from.y, width: from.width, height: from.height },
        quality: rate(Math.max(40_000, Math.round(bits))), forceTranscode: true, keyFrameInterval: 4,
        ...(source.video!.hdr && { process: flatten(size.width, size.height), processedWidth: size.width, processedHeight: size.height }),
      },
      audio,
    }, progress);
    if (blob.size <= limit || round === 2) return seal(blob, false, blob.size <= limit);
    // Encoders only aim at a bitrate: measure how far off this one was and go again.
    const sound = (ear * length) / 8;
    bits *= Math.max(0.2, (limit * 0.95 - sound) / Math.max(1, blob.size - sound));
  }
}

async function makeSound(file: Blob, source: Source, clip: Clip, settings: Settings, ext: AudioFormat, progress: Progress): Promise<Made> {
  if (!source.audio) throw new VideoError("read");
  const { codec, format } = SOUND[ext];
  let whole = ext !== "wav" && source.audio.codec === codec && (source.audio.bitrate <= settings.sound * 1150 || !source.audio.readable);
  // MP3 and OGG have no place for pauses: they must become silence.
  if (whole && source.audio.readable && (ext === "mp3" || ext === "ogg")) {
    const input = openInput(file);
    const { start, end } = span(clip, source.duration);
    whole = !paused(await pauses((await input.getPrimaryAudioTrack())!, start, end), start, end);
    input.dispose();
  }
  if (!whole) await readyAudio(codec);
  const blob = await run(file, source, clip, format(weightOf(source, clip, settings)), ext, {
    video: { discard: true },
    audio: whole ? { codec } : { codec, ...(ext !== "wav" && { quality: rate(soundRate(source, settings)) }) },
    ...(whole && { copy: COPY }),
  }, progress);
  return { blob, ext, duration: (await inspect(blob)).duration, width: 0, height: 0, fits: true, copied: whole };
}

/** Trim without encoding again. The cut begins at the nearest earlier key frame. */
async function makeSame(file: Blob, source: Source, clip: Clip, settings: Settings, progress: Progress): Promise<Made> {
  if (mustEncode(source, clip)) {
    return makeVideo(file, source, clip, { ...settings, format: source.container === "webm" ? "webm" : "mp4", aim: "quality", quality: 85, size: 0, fps: 0 }, progress);
  }
  const outs: Record<string, [string, OutputFormat]> = {
    mov: ["mov", new MovOutputFormat({ fastStart: false })], webm: ["webm", new WebMOutputFormat()], mkv: ["mkv", new MkvOutputFormat()],
    mp3: ["mp3", new Mp3OutputFormat()], wav: ["wav", new WavOutputFormat()], ogg: ["ogg", new OggOutputFormat()],
    flac: ["flac", new FlacOutputFormat()],
  };
  const [ext, format] = outs[source.container] ?? [source.video ? "mp4" : "m4a", new Mp4OutputFormat({ fastStart: source.size < 300e6 ? "in-memory" : false })];
  const same = (tracks?: "all") => run(file, source, clip, format, ext, {
    ...(tracks && { tracks }),
    copy: COPY,
    video: { rotate: (clip.turn * 90) as 0 | 90 | 180 | 270 },
    audio: { discard: clip.mute && !!source.video },
  }, progress);
  // Other languages or commentary stay too, unless the browser cannot carry them.
  const blob = await (source.video ? same("all").catch(() => same()) : same());
  const made = await inspect(blob);
  return { blob, ext, duration: made.duration, width: made.video?.width ?? 0, height: made.video?.height ?? 0, fits: true, copied: true };
}

async function makeGif(file: Blob, source: Source, clip: Clip, settings: Settings, progress: Progress): Promise<Made> {
  if (!source.video?.readable) throw new VideoError("read");
  const { applyPalette, GIFEncoder, quantize } = await import("gifenc");
  const { from, size, delay, frames } = planGif(source, clip, settings);
  const { start } = span(clip, source.duration);
  const input = openInput(file);
  try {
    const track = (await input.getPrimaryVideoTrack()) as InputVideoTrack;
    const first = await track.getFirstTimestamp();
    const sink = new CanvasSink(track, {
      ...size, fit: "fill", poolSize: 2, flip: clip.mirror,
      rotation: (((await track.getRotation()) + clip.turn * 90) % 360) as 0 | 90 | 180 | 270,
      crop: { left: from.x, top: from.y, width: from.width, height: from.height },
    });
    const copy = new OffscreenCanvas(size.width, size.height).getContext("2d", { willReadFrequently: true })!;
    const gif = GIFEncoder();
    const times = Array.from({ length: frames }, (_, at) => Math.max(first, start + (at * delay) / 100));
    let shown: Uint32Array | null = null;
    let at = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      if (frame) copy.drawImage(frame.canvas, 0, 0);
      const { data } = copy.getImageData(0, 0, size.width, size.height);
      const palette = quantize(data, 255, { format: "rgb565" });
      const index = applyPalette(data, palette, "rgb565");
      const clear = palette.length;
      palette.push([0, 0, 0]);
      // Pixels that barely moved stay as they were: the file shrinks and still areas do not flicker.
      const now = new Uint32Array(data.buffer);
      if (shown) {
        const old = new Uint8Array(shown.buffer);
        for (let i = 0; i < index.length; i++) {
          const k = i * 4;
          if (Math.abs(data[k] - old[k]) + Math.abs(data[k + 1] - old[k + 1]) + Math.abs(data[k + 2] - old[k + 2]) < 18) index[i] = clear;
          else shown[i] = now[i];
        }
      } else shown = now.slice();
      gif.writeFrame(index, size.width, size.height, { palette, delay: delay * 10, transparent: at > 0, transparentIndex: clear, dispose: 1, repeat: 0 });
      progress(++at / frames);
    }
    gif.finish();
    return { blob: new Blob([gif.bytes() as BlobPart], { type: MIME.gif }), ext: "gif", duration: (frames * delay) / 100, ...size, fits: true, copied: false };
  } finally {
    input.dispose();
  }
}

export async function convert(file: Blob, source: Source, clip: Clip, settings: Settings, progress: Progress): Promise<Made> {
  const format = formatOf(source, settings);
  if (format === "same") return makeSame(file, source, clip, settings, progress);
  if (format === "gif") return makeGif(file, source, clip, settings, progress);
  if (isAudio(format) && settings.stems !== "all") return (await import("./stems")).makeStems(file, source, clip, settings, format, progress);
  if (isAudio(format)) return makeSound(file, source, clip, settings, format, progress);
  return makeVideo(file, source, clip, settings, progress);
}
