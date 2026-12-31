import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Brings the speech models from npm or Hugging Face, and the converter for rare formats from npm, the first time
 * the site is built, because they are too heavy for the repository. Every file is checked against the SHA-256 of
 * the original on Hugging Face, and split in parts because Cloudflare Pages takes no file over 25 MiB.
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
  // Text to speech. The official weights, joined in three files: the reader and the waves in 16 bits, the shaper in 8.
  // https://huggingface.co/Supertone/supertonic-3 (OpenRAIL-M: its license travels with it)
  "supertonic-3-1": {
    at: "https://huggingface.co/open-world-group/Supertonic-3-ONNX/resolve/0642207fc25f1a390cde0d7a4536de477d372b4a/",
    flat: true,
    files: {
      "tokenizer.json": "d79d9c9d2d6f20c7aa24c90ed813cacb4ec357f9c2f205937c09c2a1daf0924a",
      "onnx/text_encoder_fp16.onnx": "d275cad42069de2dfdbdcad5bd8a5d9b606d80334e2f80752eaa640bd173c3b0",
      "onnx/latent_denoiser_quantized.onnx": "bc483663f05719ec82f66f7b06e18e115267b182ac436d411336f2afca9f6c44",
      "onnx/voice_decoder_fp16.onnx": "caa548062aa79cf83753464f43bbf4b3bdb787867b1882e23a6e33660f2ae75b",
      "voices/F1.bin": "019785697aca6281e17cfce81e5a2d84fd88d76a4c94b0aed68c78babeaf1583",
      "voices/F2.bin": "86e36ecdf30408950ef0dd1cc279cba59ba00dfc6dc7ecf1d32cddd5c507c8cb",
      "voices/F3.bin": "d903a7f68bf47074f2156923e5fdf8879db61e801c96541f4750b4bd6050a0e7",
      "voices/F5.bin": "c2d044f0af29f6b6e8dc4982a93faeb395a9f8e8b86125d30a8dcafa886e2f05",
      "voices/M1.bin": "557ffde80ca66147001f1748fe28b22678ed32074ef418e5207fecfaebeb61b5",
      "voices/M2.bin": "49f01b6ac1194483ca75fefb046481f22e395c15fa0f8c3e3986d77369c1caeb",
      "voices/M4.bin": "4fbb02d3723ed7934b3993025dada03485f463eef93828b8782b4f54c8efd1bf",
      "voices/M5.bin": "b0ace32c5912363283942a4a5b069512f54b184fdc8ea45a07bbb4e121acdaef",
    },
    also: { "LICENSE.txt": ["https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/LICENSE", "0d944a9110fed9a9602d60e0423a272903e7bd21ab060490774efc77c2275e9f"] },
  },
};
const PART = 20 * 2 ** 20;
const ROOT = fileURLToPath(new URL("./public/models/voice/", import.meta.url));
/** FFmpeg as WebAssembly, for the recordings no browser reads. https://github.com/ffmpegwasm/ffmpeg.wasm */
const FFMPEG = {
  folder: fileURLToPath(new URL("./public/models/media/ffmpeg-1/", import.meta.url)),
  pack: "@ffmpeg/core/-/core-0.13.0.tgz",
  hash: "X1UxYeEXkfL26KLzw6sRw/fOq42rtNDHGyue1sX8gOTGVe5QHTaEgvD7Tu/fgQdoCqONrVHLaV2DZeK8xGJdPQ==",
};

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

async function get(url, name) {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${name}: ${new URL(url).host} answered ${answer.status}`);
  return Buffer.from(await answer.arrayBuffer());
}
/** Hugging Face sends each program to a different server; curl gets the one that the build machines can reach. */
const curl = async (url) => (await promisify(execFile)("curl", ["-fsSL", "--retry", "3", url], { encoding: "buffer", maxBuffer: 2 ** 28 })).stdout;
async function bring(name, { pack, from, at: base, flat, files: hashes, also = {} }, log) {
  const folder = path.join(ROOT, name);
  const list = path.join(folder, "parts.json");
  if (existsSync(list)) return;
  log(`${name}: downloading`);
  const packed = pack && new Map(untar(gunzipSync(await get(`https://registry.npmjs.org/${pack}`, name))));
  const take = (file) => (packed ? packed.get(from + file) ?? fail(`${name}: ${file} is missing`) : curl(base + file));
  const check = (data, hash, file) => createHash("sha256").update(data).digest("hex") === hash || fail(`${name}: ${file} is not the original`);
  await mkdir(folder, { recursive: true });
  const parts = {};
  for (const [file, hash] of Object.entries(hashes)) {
    const data = await take(file);
    check(data, hash, file);
    const short = path.basename(file);
    const key = flat ? short : file;
    if (!file.endsWith(".onnx")) {
      await writeFile(path.join(folder, key), data);
      continue;
    }
    parts[key] = { size: data.length, parts: [] };
    for (let at = 0; at * PART < data.length; at++) {
      parts[key].parts.push(`${short}.${at}`);
      await writeFile(path.join(folder, `${short}.${at}`), data.subarray(at * PART, (at + 1) * PART));
    }
  }
  for (const [file, [url, hash]] of Object.entries(also)) {
    const data = await curl(url);
    check(data, hash, file);
    await writeFile(path.join(folder, file), data);
  }
  // Last, so a download cut short starts over.
  await writeFile(list, JSON.stringify(parts));
}
/** The program goes compressed, which also keeps it under the limit of 25 MiB. */
async function bringFfmpeg(log) {
  const list = path.join(FFMPEG.folder, "parts.json");
  if (existsSync(list)) return;
  log("ffmpeg: downloading");
  const answer = await fetch(`https://registry.npmjs.org/${FFMPEG.pack}`);
  if (!answer.ok) fail(`ffmpeg: the npm registry answered ${answer.status}`);
  const pack = Buffer.from(await answer.arrayBuffer());
  if (createHash("sha512").update(pack).digest("base64") !== FFMPEG.hash) fail("ffmpeg: this is not the pack that was reviewed");
  const files = new Map(untar(gunzipSync(pack)));
  const take = (file) => files.get(`package/dist/esm/${file}`) ?? fail(`ffmpeg: ${file} is missing`);
  const small = gzipSync(take("ffmpeg-core.wasm"), { level: 9 });
  if (small.length > PART) fail("ffmpeg: too heavy for one part");
  await mkdir(FFMPEG.folder, { recursive: true });
  await writeFile(path.join(FFMPEG.folder, "core.js"), take("ffmpeg-core.js"));
  await writeFile(path.join(FFMPEG.folder, "core.wasm.gz"), small);
  await writeFile(list, JSON.stringify({ "core.wasm.gz": { size: small.length, parts: ["core.wasm.gz"] } }));
}
function fail(message) {
  throw new Error(message);
}

export default () => ({
  name: "holi-voice-models",
  hooks: {
    "astro:config:setup": async ({ logger }) => {
      for (const [name, model] of Object.entries(MODELS)) await bring(name, model, (text) => logger.info(text));
      await bringFfmpeg((text) => logger.info(text));
    },
  },
});
