import { AutoModelForSpeechSeq2Seq, AutoProcessor, AutoTokenizer, env, AutomaticSpeechRecognitionPipeline, Tensor } from "@huggingface/transformers";
import runtime from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import glue from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import type { Engine, EngineId } from "./engine";
import { fetchModel } from "./store";
import type { Word } from "./plan";

const FOLDER: Record<EngineId, string> = { fast: "whisper-base-1", fine: "whisper-small-1" };

/** The model names the language in its first step, before any word. */
async function spoken({ model, processor }: AutomaticSpeechRecognitionPipeline, pcm: Float32Array): Promise<string> {
  const known = (model.generation_config as unknown as { lang_to_id: Record<string, number>; decoder_start_token_id: number });
  const start = new Tensor("int64", BigInt64Array.from([BigInt(known.decoder_start_token_id)]), [1, 1]);
  const { logits } = await model({ ...(await processor(pcm)), decoder_input_ids: start });
  const scores = logits.data as Float32Array;
  const [best] = Object.entries(known.lang_to_id).sort(([, a], [, b]) => scores[b] - scores[a])[0];
  return best.replace(/\W/g, "");
}

export function whisper(id: EngineId): Engine {
  let listen: AutomaticSpeechRecognitionPipeline;
  const name = FOLDER[id];
  return {
    async load(progress) {
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = "/models/voice/";
      env.useBrowserCache = false;
      // It would run the runtime from a blob, which the security policy of the site forbids.
      env.useWasmCache = false;
      env.fetch = await fetchModel(`/models/voice/${name}/`, progress);
      const wasm = env.backends.onnx.wasm!;
      wasm.wasmPaths = { wasm: new URL(runtime, location.href).href, mjs: new URL(glue, location.href).href };
      // Beyond eight, threads wait for each other.
      wasm.numThreads = self.crossOriginIsolated ? Math.min(8, Math.max(1, navigator.hardwareConcurrency - 1)) : 1;
      const [tokenizer, processor, model] = await Promise.all([
        AutoTokenizer.from_pretrained(name),
        AutoProcessor.from_pretrained(name),
        AutoModelForSpeechSeq2Seq.from_pretrained(name, { dtype: "q8", device: "wasm" }),
      ]);
      listen = new AutomaticSpeechRecognitionPipeline({ task: "automatic-speech-recognition", tokenizer, processor, model } as never);
    },
    async hear(pcm, lang) {
      if (lang === "auto") lang = await spoken(listen, pcm);
      const said = (await listen(pcm, { language: lang, task: "transcribe", return_timestamps: "word", chunk_length_s: 30 } as never)) as { chunks?: { text: string; timestamp: [number, number | null] }[] };
      const words: Word[] = [];
      const length = pcm.length / 16_000;
      for (const { text, timestamp: [start, end] } of said.chunks ?? []) {
        const clean = text.trim();
        if (!clean) continue;
        // Loose punctuation belongs to the word before.
        if (words.length && /^[^\p{L}\p{N}¿¡(“"«]+$/u.test(clean)) words[words.length - 1].text += clean;
        else words.push({ text: clean, start: Math.min(start, length), end: Math.min(end ?? length, length) });
      }
      return { words, lang };
    },
  };
}
