import { fetchModel } from "./store";

/** The few parts of FFmpeg that are used here. */
interface Core {
  FS: {
    mkdir(path: string): void;
    mount(type: unknown, options: { blobs: { name: string; data: Blob }[] }, at: string): void;
    unmount(at: string): void;
    readFile(path: string): Uint8Array<ArrayBuffer>;
    unlink(path: string): void;
    filesystems: { WORKERFS: unknown };
  };
  exec(...args: string[]): number;
  ret: number;
  reset(): void;
  setTimeout(limit: number): void;
  setLogger(hear: (line: { message: string }) => void): void;
}
export interface Converted {
  media: File;
  /** The picture could not come along. */
  soundOnly: boolean;
}

const BASE = "/models/media/ffmpeg-1/";
/** Browsers play these, so the picture only changes its wrapping. */
const PICTURES = /^(h264|hevc|av1|vp9)$/;
/** A whole video is written in memory; beyond this only its sound. */
const HEAVY = 700e6;
let core: Core | null = null;
let log: string[] = [];

async function bring(progress: (done: number, total: number) => void): Promise<Core> {
  if (core) return core;
  const get = await fetchModel(BASE, progress);
  const packed = await get(new URL(`${BASE}core.wasm.gz`, location.href));
  const program = await new Response(packed.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const wasmURL = URL.createObjectURL(new Blob([program], { type: "application/wasm" }));
  try {
    const script = new URL(`${BASE}core.js`, location.href).href;
    const { default: make } = (await import(/* @vite-ignore */ script)) as { default: (options: object) => Promise<Core> };
    // It looks for the address of the program after the #.
    core = await make({ mainScriptUrlOrBlob: `${script}#${btoa(JSON.stringify({ wasmURL, workerURL: "" }))}` });
  } finally {
    URL.revokeObjectURL(wasmURL);
  }
  core.setLogger(({ message }) => log.push(message));
  core.FS.mkdir("/in");
  return core;
}

/** Turns a recording the browser cannot read into one it can. `mute` when it holds no sound, null when it cannot be read. */
export async function convert(file: File, bytes: (done: number, total: number) => void, part: (done: number) => void): Promise<Converted | "mute" | null> {
  const { FS } = await bring(bytes);
  const run = (...args: string[]) => {
    core!.setTimeout(-1);
    core!.exec("-nostdin", "-y", ...args);
    const { ret } = core!;
    core!.reset();
    return ret;
  };
  FS.mount(FS.filesystems.WORKERFS, { blobs: [{ name: "file", data: file }] }, "/in");
  try {
    log = [];
    run("-i", "/in/file");
    const about = log.join("\n");
    if (!/Stream #.*Audio:/.test(about)) return /Stream #.*Video:/.test(about) ? "mute" : null;
    const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(about) ?? [];
    const length = h ? Number(h) * 3600 + Number(m) * 60 + Number(s) : 0;
    core!.setLogger(({ message }) => {
      const at = /time=(\d+):(\d+):([\d.]+)/.exec(message);
      if (at && length) part(Math.min(1, (Number(at[1]) * 3600 + Number(at[2]) * 60 + Number(at[3])) / length));
    });
    part(0);
    const picture = /Stream #.*Video: (\w+)(?!.*attached pic)/.exec(about)?.[1];
    // Pauses become silence, so everything that follows keeps its time.
    const steady = ["-map", "0:a:0", "-af", "aresample=async=1:first_pts=0"];
    const make = (name: string, type: string, ...args: string[]): File | null => {
      const done = run("-i", "/in/file", ...args, name) === 0;
      try {
        const data = FS.readFile(name);
        return done && data.length > 1000 ? new File([data], file.name, { type }) : null;
      } catch {
        return null;
      } finally {
        try {
          FS.unlink(name);
        } catch {
          // It was never written.
        }
      }
    };
    if (picture && PICTURES.test(picture) && file.size < HEAVY) {
      const media = make("out.mp4", "video/mp4", "-map", "0:v:0", ...steady, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart");
      if (media) return { media, soundOnly: false };
    }
    const media = make("out.flac", "audio/flac", ...steady, "-vn", "-ar", "16000", "-sample_fmt", "s16", "-c:a", "flac");
    return media && { media, soundOnly: !!picture };
  } finally {
    FS.unmount("/in");
    core!.setLogger(({ message }) => log.push(message));
  }
}
