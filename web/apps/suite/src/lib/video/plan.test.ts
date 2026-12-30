import { describe, expect, it } from "vitest";
import { centred } from "../image/plan";
import { clock, DEFAULTS, formatOf, goalOf, GOALS, planGif, planVideo, readClock, soundRate, span, weightOf, WHOLE_CLIP, type Source } from "./plan";

const phone: Source = {
  size: 180e6, duration: 90, container: "mp4",
  video: { width: 1920, height: 1080, fps: 60, codec: "avc", bitrate: 15.8e6, readable: true, hdr: false },
  audio: { codec: "aac", bitrate: 192_000, readable: true, rate: 48_000, channels: 2 },
};
const whatsapp = GOALS.find((goal) => goal.id === "whatsapp")!.settings;

describe("weight", () => {
  it("plans a video that fits, smaller only when it must", () => {
    const plan = planVideo(phone, WHOLE_CLIP, whatsapp);
    expect(plan.about).toBeLessThan(16e6);
    expect(plan.about).toBeGreaterThan(12e6);
    expect(plan.fps).toBe(30);
    expect(plan.size.height).toBe(720);
    const long = planVideo({ ...phone, duration: 900, size: 1800e6 }, WHOLE_CLIP, whatsapp);
    expect(long.size.height).toBeLessThan(480);
    expect(long.about).toBeLessThan(16e6);
  });
  it("copies a video that already fits and warns when nothing would", () => {
    const small = { ...phone, size: 5e6, video: { ...phone.video!, width: 1280, height: 720, fps: 30, bitrate: 4e5 } };
    expect(planVideo(small, WHOLE_CLIP, whatsapp).copy).toBe(true);
    expect(planVideo({ ...small, video: { ...small.video, codec: "hevc" } }, WHOLE_CLIP, whatsapp).copy).toBe(false);
    expect(planVideo({ ...phone, duration: 4 * 3600 }, WHOLE_CLIP, whatsapp).fits).toBe(false);
  });
  it("copies only what the format holds and what begins where it began", () => {
    const best = { ...DEFAULTS, quality: 100 };
    expect(planVideo(phone, WHOLE_CLIP, best).copy).toBe(true);
    expect(planVideo(phone, { ...WHOLE_CLIP, end: 20 }, best).copy).toBe(true);
    expect(planVideo(phone, { ...WHOLE_CLIP, start: 5 }, best).copy).toBe(false);
    expect(planVideo(phone, WHOLE_CLIP, { ...best, format: "webm" }).copy).toBe(false);
  });
  it("never spends more than the original", () => {
    const light = { ...phone, video: { ...phone.video!, bitrate: 1e6 } };
    expect(planVideo(light, WHOLE_CLIP, DEFAULTS).video).toBeLessThanOrEqual(1e6);
  });
});

describe("frames", () => {
  it("crops after turning and keeps even sides", () => {
    const { from, size } = planVideo(phone, { ...WHOLE_CLIP, turn: 1, crop: centred({ width: 1080, height: 1920 }, 1) }, { ...DEFAULTS, size: 480 });
    expect(from).toEqual({ x: 0, y: 420, width: 1080, height: 1080 });
    expect(size).toEqual({ width: 480, height: 480 });
    const odd = planVideo({ ...phone, video: { ...phone.video!, width: 1279, height: 717 } }, WHOLE_CLIP, DEFAULTS).size;
    expect([odd.width % 2, odd.height % 2]).toEqual([0, 0]);
  });
  it("counts GIF frames in hundredths", () => {
    expect(planGif(phone, { ...WHOLE_CLIP, start: 2, end: 4 }, { ...DEFAULTS, gifFps: 20 })).toMatchObject({ delay: 5, frames: 40, size: { width: 480, height: 270 } });
  });
});

describe("choices", () => {
  it("recognises a goal by what matters to it", () => {
    for (const goal of GOALS) expect(goalOf({ ...goal.settings, ...(goal.id === "gif" && { quality: 30 }) })?.id).toBe(goal.id);
    expect(goalOf({ ...DEFAULTS, quality: 33 })).toBeUndefined();
  });
  it("turns recordings into sound, whatever the format", () => {
    const voice: Source = { ...phone, video: undefined };
    expect(formatOf(voice, DEFAULTS)).toBe("mp3");
    expect(formatOf(voice, { ...DEFAULTS, format: "wav" })).toBe("wav");
    expect(formatOf(phone, DEFAULTS)).toBe("mp4");
  });
});

describe("sound", () => {
  it("does not inflate a light recording", () => {
    const note: Source = { ...phone, video: undefined, audio: { ...phone.audio!, codec: "opus", bitrate: 32_000 } };
    expect(soundRate(note, DEFAULTS)).toBe(96_000);
    expect(soundRate(phone, DEFAULTS)).toBe(192_000);
    expect(soundRate(phone, { ...DEFAULTS, sound: 320 })).toBe(320_000);
  });
});

describe("voice and music", () => {
  it("counts both files and is its own choice", () => {
    const wav: typeof DEFAULTS = { ...DEFAULTS, format: "wav" };
    expect(weightOf(phone, WHOLE_CLIP, { ...wav, stems: "voice" })).toBe(90 * 44_100 * 4);
    expect(weightOf(phone, WHOLE_CLIP, { ...wav, stems: "both" })).toBe(90 * 44_100 * 8);
    expect(goalOf({ ...DEFAULTS, format: "mp3", stems: "voice" })).toBeUndefined();
    expect(goalOf({ ...DEFAULTS, stems: "both" })?.id).toBe("light");
  });
});

describe("times", () => {
  it("writes and reads them", () => {
    expect([clock(65.34), clock(3725.5), clock(59.96), clock(7.9, false)]).toEqual(["1:05.3", "1:02:05.5", "1:00.0", "0:07"]);
    expect([readClock("75"), readClock("1:15,5"), readClock("1:02:03")]).toEqual([75, 75.5, 3723]);
    expect([readClock(""), readClock("abc"), readClock("1:2:3:4")]).toEqual([NaN, NaN, NaN]);
  });
  it("keeps a cut inside the file", () => {
    expect(span({ start: 5, end: 0 }, 20)).toEqual({ start: 5, end: 20, length: 15 });
    expect(span({ start: 5, end: 99 }, 20).end).toBe(20);
  });
});
