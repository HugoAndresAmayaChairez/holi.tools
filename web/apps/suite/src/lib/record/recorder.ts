import { videoRate, type Part } from "./edit";
import { addChunk, type Take } from "./takes";

/** Best first. avc3 lets a shared window change size halfway. */
const VIDEO = [
  ["video/mp4", "avc3.640033", "mp4a.40.2"],
  ["video/mp4", "avc3.640033", "opus"],
  ["video/webm", "vp9", "opus"],
  ["video/webm", "vp8", "opus"],
  ["video/mp4", "avc1.640033", "mp4a.40.2"],
  ["video/mp4", "avc1.42E01E", "mp4a.40.2"],
];
const AUDIO = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

export function typeFor(stream: MediaStream): string {
  const sound = stream.getAudioTracks().length > 0;
  const all = stream.getVideoTracks().length ? VIDEO.map(([box, picture, voice]) => `${box};codecs=${picture}${sound ? `,${voice}` : ""}`) : AUDIO;
  return all.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

/** Records each stream to its own file and saves it as it goes, so a closed tab loses only the last few seconds. */
export class Recorder {
  private machines: { part: Part; machine: MediaRecorder; ended: Promise<void> }[] = [];
  private writes: Promise<unknown> = Promise.resolve();
  private since = 0;
  private before = 0;
  paused = false;

  constructor(private take: Take, streams: Partial<Record<Part, MediaStream>>, private failed: (error: unknown) => void, private saved: () => void) {
    for (const [part, stream] of Object.entries(streams) as [Part, MediaStream][]) {
      const mimeType = typeFor(stream);
      const [video] = stream.getVideoTracks();
      const { width = 1920, height = 1080 } = video?.getSettings() ?? {};
      const machine = new MediaRecorder(stream, {
        ...(mimeType && { mimeType }),
        ...(video && { videoBitsPerSecond: videoRate(width, height, take.fps) }),
        audioBitsPerSecond: 160_000,
        // MP4 is only written up to the last key frame. Without this, a closed tab would lose almost everything.
        videoKeyFrameIntervalDuration: 2000,
      } as MediaRecorderOptions);
      machine.ondataavailable = ({ data }) => {
        if (!data.size) return;
        take.bytes += data.size;
        take.seconds = this.seconds;
        this.writes = this.writes.then(() => addChunk(take.id, part, data)).then(saved).catch(failed);
      };
      machine.onerror = (event) => failed((event as ErrorEvent).error ?? event);
      const ended = new Promise<void>((resolve) => machine.addEventListener("stop", () => resolve(), { once: true }));
      this.machines.push({ part, machine, ended });
      take.parts.push({ part, type: mimeType, sound: stream.getAudioTracks().length > 0 });
    }
  }
  get seconds(): number {
    return (this.before + (this.since ? performance.now() - this.since : 0)) / 1000;
  }
  start(): void {
    for (const { machine } of this.machines) machine.start(2000);
    this.since = performance.now();
  }
  pause(on: boolean): void {
    if (on === this.paused || (!this.since && !this.paused)) return;
    this.paused = on;
    if (on) {
      this.before += performance.now() - this.since;
      this.since = 0;
    } else this.since = performance.now();
    for (const { machine } of this.machines) {
      if (machine.state === "inactive") continue;
      if (on) machine.pause();
      else machine.resume();
    }
  }
  /** Ends once every chunk is on disk. */
  async stop(): Promise<void> {
    this.take.seconds = this.seconds;
    this.before = this.take.seconds * 1000;
    this.since = 0;
    for (const { machine } of this.machines) if (machine.state !== "inactive") machine.stop();
    await Promise.all(this.machines.map(({ ended }) => ended));
    await this.writes;
    this.take.parts = this.take.parts.map((part) => {
      const type = this.machines.find((one) => one.part === part.part)?.machine.mimeType;
      return { ...part, type: type || part.type };
    });
  }
}
