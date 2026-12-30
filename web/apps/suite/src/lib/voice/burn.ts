import { canEncodeAudio, canEncodeVideo, Conversion, Mp4OutputFormat, Output, Quality } from "mediabunny";
import { openInput, VideoError } from "../video/convert";
import { DEFAULTS, planVideo, WHOLE_CLIP, type Source } from "../video/plan";
import { partsTarget } from "../video/target";
import { drawCaption, FONT, type Style } from "./caption";
import { at, type Cue, type Shape } from "./cues";

export interface BurnJob {
  file: File;
  source: Source;
  cues: Cue[];
  style: Style;
  shape: Shape;
  font: string;
}

/** Writes the subtitles on every frame. The sound is copied as it was when MP4 allows it. */
export async function burn({ file, source, cues, style, shape, font }: BurnJob, progress: (part: number) => void): Promise<{ video: Blob; ext: string }> {
  if (!source.video?.readable) throw new VideoError("read");
  const face = new FontFace(FONT, `url(${font})`, { weight: "100 900" });
  // Without it the text still comes out, in the letters of the system.
  await face.load().then(() => (self as unknown as { fonts: FontFaceSet }).fonts.add(face), console.warn);

  const plan = planVideo(source, WHOLE_CLIP, { ...DEFAULTS, format: "mp4", aim: "quality", quality: 85, size: 0, fps: 0 });
  const { width, height } = plan.size;
  const quality = new Quality({ bitrate: Math.round(plan.video) });
  if (!(await canEncodeVideo("avc", { width, height, quality }))) throw new VideoError("codec");
  const copied = source.audio?.codec === "aac" || source.audio?.codec === "mp3";
  if (source.audio && !copied && !(await canEncodeAudio("aac"))) (await import("@mediabunny/aac-encoder")).registerAacEncoder();

  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext("2d", { alpha: false })!;
  const input = openInput(file);
  try {
    const { target, parts } = partsTarget();
    const conversion = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: plan.about < 300e6 ? "in-memory" : false }), target }),
      tracks: "primary",
      video: {
        codec: "avc", quality, width, height, fit: "fill", forceTranscode: true, allowTransformationMetadata: false,
        processedWidth: width, processedHeight: height,
        process: (sample) => {
          sample.draw(pen, 0, 0, width, height);
          const cue = at(cues, sample.timestamp + sample.duration / 2);
          if (cue) drawCaption(pen, width, height, cue, sample.timestamp, style, shape);
          return canvas;
        },
      },
      audio: copied || !source.audio ? {} : { codec: "aac", quality: new Quality({ bitrate: 160_000 }) },
      tags: () => ({}),
      showWarnings: false,
    });
    const lost = conversion.discardedTracks.find(({ reason }) => reason !== "discarded_by_user");
    if (lost) throw new VideoError(/source_codec/.test(lost.reason) ? "read" : "codec");
    if (!conversion.isValid) throw new VideoError("write");
    conversion.onProgress = progress;
    await conversion.execute();
    return { video: parts.blob("video/mp4"), ext: "mp4" };
  } finally {
    input.dispose();
  }
}
