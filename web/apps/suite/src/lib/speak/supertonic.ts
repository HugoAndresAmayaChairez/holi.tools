import * as ort from "onnxruntime-web/wasm";
import runtime from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import glue from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import { fetchModel } from "../voice/store";
import { MODEL, RATE } from "./voices";

/** Supertonic 3: three networks. One reads the text, one shapes the sound from noise in a few steps and one turns it into waves. */
/** Samples in one column of the sound before it becomes waves, and numbers in it. */
const COLUMN = 512 * 6;
const DEPTH = 24 * 6;
/** Five steps are faster, but the voice sounds clearly worse. */
const STEPS = 8;
/** The makers' own normal speed. */
const NORMAL = 1.05;

export interface Speaker {
  say(text: string, lang: "es" | "en", voice: string, speed: number): Promise<Float32Array>;
}

/** Noise that is always the same for the same text, so a sentence sounds the same every time. */
function noise(length: number, seed: number): Float32Array {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  return Float32Array.from({ length }, () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()));
}
const seedOf = (text: string) => [...text].reduce((sum, letter) => (Math.imul(sum, 31) + letter.codePointAt(0)!) | 0, 7);

export async function supertonic(progress: (done: number, total: number) => void): Promise<Speaker> {
  const base = `/models/voice/${MODEL}/`;
  const wasm = ort.env.wasm;
  wasm.wasmPaths = { wasm: new URL(runtime, location.href).href, mjs: new URL(glue, location.href).href };
  // Beyond eight, threads wait for each other.
  wasm.numThreads = self.crossOriginIsolated ? Math.min(8, Math.max(1, navigator.hardwareConcurrency - 1)) : 1;
  ort.env.logLevel = "error";
  const get = await fetchModel(base, progress);
  const bytes = async (name: string) => {
    const answer = await get(base + name);
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    return answer.arrayBuffer();
  };
  const { model } = JSON.parse(new TextDecoder().decode(await bytes("tokenizer.json"))) as { model: { vocab: Record<string, number> } };
  const known = new Map(Object.entries(model.vocab));
  // One after another: each file leaves memory before the next arrives.
  const open = async (name: string) => ort.InferenceSession.create(new Uint8Array(await bytes(name)), { executionProviders: ["wasm"], logSeverityLevel: 3 });
  const reader = await open("text_encoder_fp16.onnx");
  const shaper = await open("latent_denoiser_quantized.onnx");
  const waves = await open("voice_decoder_fp16.onnx");
  const styles = new Map<string, ort.Tensor>();
  const styleOf = async (voice: string) => {
    let style = styles.get(voice);
    if (!style) {
      const data = new Float32Array(await bytes(`${voice}.bin`));
      styles.set(voice, (style = new ort.Tensor("float32", data, [1, data.length / 128, 128])));
    }
    return style;
  };
  const one = (value: number) => new ort.Tensor("float32", [value], [1]);

  return {
    async say(text, lang, voice, speed) {
      const style = await styleOf(voice);
      const ids = [...`<${lang}>${text}</${lang}>`.normalize("NFKD")].flatMap((letter) => known.get(letter) ?? []);
      const mask = new ort.Tensor("int64", new BigInt64Array(ids.length).fill(1n), [1, ids.length]);
      const read = await reader.run({ input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, ids.length]), attention_mask: mask, style });
      const samples = Math.ceil((Number(read.durations.data[0]) / (speed * NORMAL)) * RATE);
      const columns = Math.max(1, Math.ceil(samples / COLUMN));
      const whole = new ort.Tensor("int64", new BigInt64Array(columns).fill(1n), [1, columns]);
      let latents: ort.Tensor = new ort.Tensor("float32", noise(DEPTH * columns, seedOf(text)), [1, DEPTH, columns]);
      for (let step = 0; step < STEPS; step++)
        ({ denoised_latents: latents } = await shaper.run({ noisy_latents: latents, encoder_outputs: read.last_hidden_state, latent_mask: whole, attention_mask: mask, timestep: one(step), num_inference_steps: one(STEPS), style }));
      const { waveform } = await waves.run({ latents });
      return trim((waveform.data as Float32Array).subarray(0, samples));
    },
  };
}
/** Every sentence brings its own silence, of any length. The pauses are ours to decide. */
export function trim(sound: Float32Array): Float32Array {
  const window = RATE / 100;
  const loud = (at: number) => {
    let sum = 0;
    for (let i = at; i < Math.min(at + window, sound.length); i++) sum += sound[i] ** 2;
    return sum / window > 1e-5;
  };
  let from = 0;
  while (from + window < sound.length && !loud(from)) from += window;
  let to = sound.length;
  while (to - window > from && !loud(to - window)) to -= window;
  if (to - window <= from) return sound;
  const kept = sound.slice(Math.max(0, from - 2 * window), Math.min(sound.length, to + 5 * window));
  // A soft edge, so that no cut can click.
  const fade = Math.min(window, kept.length >> 1);
  for (let i = 0; i < fade; i++) {
    kept[i] *= i / fade;
    kept[kept.length - 1 - i] *= i / fade;
  }
  return kept;
}
