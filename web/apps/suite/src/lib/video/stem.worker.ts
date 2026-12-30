import start, { Net } from "@holi/wasm-stems";

/** One network in its own thread: voice and music are guessed at the same time. */
export type StemAsk = { model: string } | { block: Float32Array };
export type StemReply = { got: number } | { ready: true } | { guess: Float32Array } | { error: "net" | "run" };

const say = (reply: StemReply, move: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, move);
let net: Net | null = null;

async function load(model: string) {
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    const [answer] = await Promise.all([fetch(`/models/${model}`), start()]);
    if (!answer.ok || !answer.body) throw new Error(String(answer.status));
    const reader = answer.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      say({ got: (size += value.length) });
    }
  } catch (error) {
    console.error(error);
    return say({ error: "net" });
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  net = new Net(all);
  say({ ready: true });
}

self.onmessage = async ({ data }: MessageEvent<StemAsk>) => {
  try {
    if ("model" in data) return await load(data.model);
    const guess = net!.guess(data.block);
    say({ guess }, [guess.buffer]);
  } catch (error) {
    console.error(error);
    say({ error: "run" });
  }
};
