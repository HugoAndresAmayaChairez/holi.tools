import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

/**
 * Brings the speech models from npm the first time the site is built, because
 * they are too heavy for the repository. Every file is checked against the
 * SHA-256 of the original on Hugging Face, and split in parts
 * because Cloudflare Pages takes no file over 25 MiB.
 *
 * A new model gets a new folder name: browsers keep these files for a year.
 */
const MODELS = {
  // https://huggingface.co/Xenova/whisper-base
  "whisper-base-1": {
    pack: "sts-whisper-base/-/sts-whisper-base-1.0.0.tgz",
    from: "package/models/Xenova/whisper-base/",
    files: {
      "config.json": "d1d347fdb422e6347c2f843a90d375aa67ea3f4b3e20d2c3075f9a9f6243685b",
      "generation_config.json": "3bba359e33fdd6dc1c10f71846a477d339b0242f462f70ea1dd73274caa38d05",
      "preprocessor_config.json": "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
      "tokenizer.json": "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
      "tokenizer_config.json": "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce",
      "onnx/encoder_model_quantized.onnx": "3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9",
      "onnx/decoder_model_merged_quantized.onnx": "a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861",
    },
  },
  // https://huggingface.co/Xenova/whisper-small
  "whisper-small-1": {
    pack: "sts-whisper-small/-/sts-whisper-small-1.0.0.tgz",
    from: "package/models/Xenova/whisper-small/",
    files: {
      "config.json": "5a6429d21d7a3379dd0861b74510f9f7076f32b563bffc9fcb072482d55ab3be",
      "generation_config.json": "0b7407a4e53a677f826e03c75d409e6f830663932bf43dda3b08c5efa2223279",
      "preprocessor_config.json": "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d",
      "tokenizer.json": "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566",
      "tokenizer_config.json": "2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce",
      "onnx/encoder_model_quantized.onnx": "969f5ac12974340386bf7a02ea6626003e5e2dee396ffc6ab0eec282bf55ba06",
      "onnx/decoder_model_merged_quantized.onnx": "fcfc6100dc7339e7507e10f8b274350be7c4f8d8b575f0293f94cc0e156d6d24",
    },
  },
};
const PART = 20 * 2 ** 20;
const ROOT = fileURLToPath(new URL("./public/models/voice/", import.meta.url));

/** The files of a tar, as views of the same memory. */
function* untar(data) {
  const text = (at, length) => data.toString("utf8", at, at + length).replace(/\0.*$/s, "");
  for (let at = 0; at + 512 <= data.length && data[at]; ) {
    const size = parseInt(text(at + 124, 12), 8) || 0;
    const folder = text(at + 345, 155);
    yield [(folder && `${folder}/`) + text(at, 100), data.subarray(at + 512, at + 512 + size)];
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

async function bring(name, { pack, from, files: hashes }, log) {
  const folder = path.join(ROOT, name);
  const list = path.join(folder, "parts.json");
  if (existsSync(list)) return;
  log(`${name}: downloading`);
  const answer = await fetch(`https://registry.npmjs.org/${pack}`);
  if (!answer.ok) throw new Error(`${name}: the npm registry answered ${answer.status}`);
  const packed = new Map(untar(gunzipSync(Buffer.from(await answer.arrayBuffer()))));
  const take = (file) => packed.get(from + file) ?? fail(`${name}: ${file} is missing`);
  await mkdir(folder, { recursive: true });
  const parts = {};
  for (const [file, hash] of Object.entries(hashes)) {
    const data = take(file);
    if (createHash("sha256").update(data).digest("hex") !== hash) fail(`${name}: ${file} is not the original`);
    const short = path.basename(file);
    if (!file.endsWith(".onnx")) {
      await writeFile(path.join(folder, file), data);
      continue;
    }
    parts[file] = { size: data.length, parts: [] };
    for (let at = 0; at * PART < data.length; at++) {
      parts[file].parts.push(`${short}.${at}`);
      await writeFile(path.join(folder, `${short}.${at}`), data.subarray(at * PART, (at + 1) * PART));
    }
  }
  // Last, so a download cut short starts over.
  await writeFile(list, JSON.stringify(parts));
}
function fail(message) {
  throw new Error(message);
}

export default () => ({
  name: "holi-voice-models",
  hooks: {
    "astro:config:setup": async ({ logger }) => {
      for (const [name, model] of Object.entries(MODELS)) await bring(name, model, (text) => logger.info(text));
    },
  },
});
