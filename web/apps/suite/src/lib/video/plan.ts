import { t } from "../i18n";
import { outputOf, UNTOUCHED, type Crop, type Edit, type Size } from "../image/plan";

/** What to do with each video or recording: pure decisions, no frames. */
export type VideoFormat = "mp4" | "webm";
export type AudioFormat = "mp3" | "m4a" | "wav" | "ogg";
export type Format = "same" | VideoFormat | "gif" | AudioFormat;

/** Which part of the sound to save: everything, or voice and music apart. */
export type Stems = "all" | "voice" | "music" | "both";

export interface Settings {
  format: Format;
  stems: Stems;
  /** Aim for a quality, or for a maximum weight. */
  aim: "quality" | "weight";
  /** 100 copies the original track when it fits the new format. */
  quality: number;
  /** Megabytes of 1,000,000 bytes. */
  weight: number;
  /** Shortest side in pixels, as in "720p"; 0 keeps the original. */
  size: number;
  /** Most frames per second; 0 keeps the original. */
  fps: number;
  /** Kilobits per second when the result is a sound file. */
  sound: number;
  gifWidth: number;
  gifFps: number;
}
export const DEFAULTS: Settings = { format: "mp4", stems: "all", aim: "quality", quality: 70, weight: 16, size: 0, fps: 0, sound: 192, gifWidth: 480, gifFps: 14 };

export const GOALS: { id: string; name: string; note: string; settings: Settings }[] = [
  { id: "whatsapp", name: "WhatsApp", note: t("MP4 de menos de 16 MB, para enviarlo como video y no como documento."), settings: { ...DEFAULTS, aim: "weight", weight: 16, size: 720, fps: 30 } },
  { id: "mail", name: t("Correo"), note: t("MP4 de menos de 18 MB: al adjuntarlo crece y así cabe en 25 MB."), settings: { ...DEFAULTS, aim: "weight", weight: 18, size: 1080, fps: 30 } },
  { id: "light", name: t("Aligerar"), note: t("MP4 del mismo tamaño y mucho menos peso."), settings: DEFAULTS },
  { id: "cut", name: t("Solo recortar"), note: t("Al instante y sin perder calidad."), settings: { ...DEFAULTS, format: "same" } },
  { id: "gif", name: "GIF", note: t("Animación sin sonido. Mejor de pocos segundos."), settings: { ...DEFAULTS, format: "gif" } },
  { id: "sound", name: t("Sacar el audio"), note: t("Guarda solo el sonido en MP3."), settings: { ...DEFAULTS, format: "mp3" } },
  { id: "stems", name: t("Separar voz y música"), note: t("Una canción o video en dos archivos: solo la voz y solo la música, para karaoke o para editar."), settings: { ...DEFAULTS, format: "mp3", stems: "both" } },
];

/** Settings that change the result of each format; the rest do not count when comparing. */
function relevant(settings: Settings): string {
  const { format, stems, aim, quality, weight, size, fps, sound, gifWidth, gifFps } = settings;
  if (format === "same") return format;
  if (format === "wav") return [format, stems].join();
  if (format === "gif") return [format, gifWidth, gifFps].join();
  if (isAudio(format)) return [format, stems, sound].join();
  return [format, aim, aim === "weight" ? weight : quality, size, fps].join();
}
export const goalOf = (settings: Settings) => GOALS.find((goal) => relevant(goal.settings) === relevant(settings));
export const isAudio = (format: string): format is AudioFormat => ["mp3", "m4a", "wav", "ogg"].includes(format);

/** What we learned from a file by opening it. */
export interface Source {
  size: number;
  duration: number;
  container: string;
  video?: Size & { fps: number; codec: string | null; bitrate: number; readable: boolean; hdr: boolean };
  audio?: { codec: string | null; bitrate: number; readable: boolean; rate: number; channels: number };
}
export interface Clip extends Edit {
  /** Seconds of the original to keep; an end of 0 means until it finishes. */
  start: number;
  end: number;
  mute: boolean;
}
export const WHOLE_CLIP: Clip = { ...UNTOUCHED, start: 0, end: 0, mute: false };

export const span = (clip: Pick<Clip, "start" | "end">, duration: number) => {
  const end = clip.end > 0 ? Math.min(clip.end, duration) : duration;
  const start = Math.min(Math.max(0, clip.start), end);
  return { start, end, length: end - start };
};
const reframed = (clip: Clip) => clip.mirror || clip.crop.width < 1 || clip.crop.height < 1;

/** The file each source really becomes: a recording cannot become a video. */
export function formatOf(source: Source, settings: Settings): Exclude<Format, "same"> | "same" {
  const { format } = settings;
  if (!source.video && !isAudio(format) && format !== "same") return format === "webm" ? "ogg" : "mp3";
  return format;
}

const STEPS = [2160, 1440, 1080, 720, 540, 480, 360, 240];
const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
/** Data grows a little slower than the frame rate, because close frames look alike. */
const load = (size: Size, fps: number) => size.width * size.height * 30 * (fps / 30) ** 0.6;
/** H.264 needs about this many bits per pixel before blocks show. */
const LEAST = 0.04;
const THRIFT: Record<VideoFormat, number> = { mp4: 1, webm: 0.65 };

export interface VideoPlan {
  from: Crop;
  size: Size;
  fps: number;
  /** Bits per second. */
  video: number;
  audio: number;
  /** Weight we expect, in bytes. */
  about: number;
  /** The original already does the job, so its data can be copied. */
  copy: boolean;
  /** False when even the smallest video is likely to weigh too much. */
  fits: boolean;
}

function resized(source: Size, clip: Clip, side: number): { from: Crop; size: Size } {
  const { from } = outputOf(source, clip, { width: 0, height: 0 });
  const scale = side ? Math.min(1, side / Math.min(from.width, from.height)) : 1;
  return { from, size: { width: even(from.width * scale), height: even(from.height * scale) } };
}

export function planVideo(source: Source, clip: Clip, settings: Settings): VideoPlan {
  const video = source.video!;
  const format: VideoFormat = settings.format === "webm" ? "webm" : "mp4";
  const { length } = span(clip, source.duration);
  const seconds = Math.max(0.1, length);
  const sound = !!source.audio && !clip.mute;
  const fps = Math.min(video.fps || 30, settings.fps || 240);
  const thrift = THRIFT[format];

  let { from, size } = resized(video, clip, settings.size);
  const same = !reframed(clip) && clip.turn === 0 && size.width >= video.width - 1 && size.height >= video.height - 1;
  const steady = !settings.fps || video.fps <= settings.fps + 1;
  // A copy can only begin at a key frame, so it would keep moments from before the cut.
  const { start } = span(clip, source.duration);
  const part = source.duration ? seconds / source.duration : 1;
  const weighs = source.size * part - (clip.mute ? ((source.audio?.bitrate ?? 0) * seconds) / 8 : 0);

  if (settings.aim === "weight") {
    const limit = settings.weight * 1e6;
    const plays = format === "mp4"
      ? video.codec === "avc" && (!sound || source.audio!.codec === "aac")
      : ["vp8", "vp9"].includes(video.codec ?? "") && (!sound || ["opus", "vorbis"].includes(source.audio!.codec ?? ""));
    const total = (limit * 8 * 0.96) / seconds;
    const audio = sound ? Math.round(Math.min(128_000, Math.max(40_000, total * 0.12))) : 0;
    const room = Math.max(60_000, total - audio);
    const least = LEAST * thrift;
    if (room < load(size, fps) * least) {
      const now = Math.min(size.width, size.height);
      const lower = STEPS.filter((step) => step < now);
      for (const step of lower) {
        ({ from, size } = resized(video, clip, step));
        if (room >= load(size, fps) * least) break;
      }
    }
    // More bits than this cannot be seen, so short clips stay lighter than the limit.
    const top = capped(load(size, fps) * 0.16 * thrift, video, size, format);
    const bits = Math.round(Math.min(room, top));
    return {
      from, size, fps, video: bits, audio,
      about: ((bits + audio) * seconds) / 8,
      copy: same && steady && start === 0 && plays && weighs <= limit * 0.98,
      fits: total - audio >= load(size, fps) * least * 0.35,
    };
  }
  const bits = Math.round(capped(load(size, fps) * 0.02 * 10 ** (settings.quality / 100) * thrift, video, size, format));
  const audio = sound ? (settings.quality >= 90 ? 192_000 : settings.quality >= 50 ? 128_000 : 96_000) : 0;
  const holds = format === "mp4"
    ? ["avc", "hevc", "vp9", "av1"].includes(video.codec ?? "") && (!sound || ["aac", "mp3", "opus"].includes(source.audio!.codec ?? ""))
    : ["vp8", "vp9", "av1"].includes(video.codec ?? "") && (!sound || ["opus", "vorbis"].includes(source.audio!.codec ?? ""));
  const copy = settings.quality === 100 && same && steady && start === 0 && holds;
  return { from, size, fps, video: bits, audio, about: copy ? weighs : ((bits + audio) * seconds) / 8, copy, fits: true };
}
/** Spending more than the original did only adds weight. */
function capped(bits: number, video: NonNullable<Source["video"]>, size: Size, format: VideoFormat): number {
  if (!video.bitrate) return bits;
  const newer = ["hevc", "vp9", "av1"].includes(video.codec ?? "");
  const older = format === "mp4" && newer ? 1.5 : 1;
  const area = Math.min(1, (size.width * size.height) / (video.width * video.height));
  return Math.min(bits, video.bitrate * older * area ** 0.75);
}

export function planGif(source: Source, clip: Clip, settings: Settings): { from: Crop; size: Size; delay: number; frames: number } {
  const { from } = outputOf(source.video!, clip, { width: 0, height: 0 });
  const scale = Math.min(1, settings.gifWidth / from.width);
  // GIF counts time in hundredths of a second.
  const delay = Math.max(2, Math.round(100 / settings.gifFps));
  return {
    from,
    size: { width: Math.max(1, Math.round(from.width * scale)), height: Math.max(1, Math.round(from.height * scale)) },
    delay,
    frames: Math.max(1, Math.ceil((span(clip, source.duration).length * 100) / delay)),
  };
}

/** Bits per second for a sound file. A light voice note gains nothing from a heavy copy. */
export function soundRate(source: Source, settings: Settings): number {
  const enough = (source.audio?.bitrate || Infinity) * 1.4;
  return 1000 * (([96, 128, 160, 192, 256] as number[]).find((step) => step >= settings.sound || step * 1000 >= enough) ?? settings.sound);
}

/** Expected weight in bytes, or 0 when it cannot be known. */
export function weightOf(source: Source, clip: Clip, settings: Settings): number {
  const format = formatOf(source, settings);
  const { length } = span(clip, source.duration);
  if (format === "gif") return 0;
  if (format === "same") return source.duration ? (source.size * length) / source.duration : 0;
  if (!source.audio && isAudio(format)) return 0;
  const files = settings.stems === "both" ? 2 : 1;
  // Parts always come out in stereo at 44,100 Hz.
  if (format === "wav") return files * length * (settings.stems === "all" ? source.audio!.rate * source.audio!.channels : 88_200) * 2;
  if (isAudio(format)) return (files * length * soundRate(source, settings)) / 8;
  return planVideo(source, clip, settings).about;
}

/** Copying whole tracks cannot crop or mirror, so those edits need a new encode. */
export const mustEncode = (source: Source, clip: Clip) => !!source.video && (reframed(clip) || (clip.turn !== 0 && source.container === "webm"));

/** "1:05.3", or "1:02:05.3" from an hour on. */
export function clock(seconds: number, tenths = true): string {
  const all = tenths ? Math.round(seconds * 10) : Math.floor(seconds) * 10;
  const hours = Math.floor(all / 36_000);
  const minutes = Math.floor(all / 600) % 60;
  const rest = `${String(Math.floor(all / 10) % 60).padStart(2, "0")}${tenths ? `.${all % 10}` : ""}`;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}
/** Read "75", "1:15" or "1:02:03,5"; NaN when it is not a time. */
export function readClock(text: string): number {
  const parts = text.trim().replace(",", ".").split(":");
  if (!parts[0] || parts.length > 3 || parts.some((part) => !/^\d+(\.\d+)?$/.test(part))) return NaN;
  return parts.reduce((sum, part) => sum * 60 + Number(part), 0);
}
