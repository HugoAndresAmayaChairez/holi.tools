import start, { Press } from "@holi/wasm-docs";
import engineUrl from "@holi/wasm-docs/engine.wasm?url";
import type { Drawn, Job, Reply, Request } from "./engine";

const DESIGNS = import.meta.glob<string>("./designs/*.typ", { query: "?raw", import: "default", eager: true });
/** Unpacked size, to show progress: servers send it compressed and do not say the real one. */
const ENGINE_SIZE = 22_900_000;

const send = (reply: Reply, move: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, move);
const text = new TextEncoder();
let press: Promise<Press> | null = null;
const fonts = new Map<string, Promise<void>>();
const pictures = new Map<string, Blob>();

async function open(): Promise<Press> {
  const answer = await fetch(engineUrl);
  if (!answer.ok || !answer.body) throw new Error("Engine");
  let got = 0;
  let told = 0;
  const counted = answer.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(part, next) {
      got += part.length;
      const share = Math.min(0.99, got / ENGINE_SIZE);
      if (share - told > 0.02) send({ progress: (told = share) });
      next.enqueue(part);
    },
  }));
  await start({ module_or_path: new Response(counted, { headers: { "Content-Type": "application/wasm" } }) });
  const made = new Press();
  for (const [path, code] of Object.entries(DESIGNS)) made.file(path.split("/").pop()!, text.encode(code));
  return made;
}
/** A failed download is tried again the next time. */
const ready = () => (press ??= open().catch((error) => { press = null; throw error; }));
async function addFont(made: Press, name: string): Promise<void> {
  if (!fonts.has(name)) {
    fonts.set(name, (async () => {
      const answer = await fetch(`/fonts/docs/${name}.ttf`);
      if (!answer.ok) throw new Error(`Font ${name}`);
      if (!made.font(new Uint8Array(await answer.arrayBuffer()))) throw new Error(`Font ${name}`);
    })());
  }
  try {
    await fonts.get(name);
  } catch (error) {
    fonts.delete(name);
    throw error;
  }
}

/** Space and size to try, from the most open to the tightest that still reads well. */
const OPEN = [1.35, 1.2, 1.1, 1];
const TIGHT: [gap: number, size: number][] = [[0.9, 1], [0.8, 1], [0.75, 0.97], [0.7, 0.94], [0.65, 0.91]];

async function lay(job: Job): Promise<{ made: Press; pages: number }> {
  const made = await ready();
  await Promise.all(job.fonts.map((name) => addFont(made, name)));
  for (const { name, blob } of job.pictures) {
    if (pictures.get(name) === blob) continue;
    made.file(name, new Uint8Array(await blob.arrayBuffer()));
    pictures.set(name, blob);
  }
  made.file("main.typ", text.encode(`#include "${job.design}.typ"`));
  const attempt = (gap?: number, size = 1) => {
    const data = gap === undefined ? job.data : { ...job.data, gap, size: job.data.size * size };
    made.file("data.json", text.encode(JSON.stringify(data)));
    return made.set();
  };
  if (!job.fit) return { made, pages: attempt() };
  const pages = attempt(1);
  if (pages === 1) {
    // A short document breathes; the first one that stays on the page wins.
    for (const gap of OPEN) if (attempt(gap) === 1) break;
    return { made, pages };
  }
  // A longer one gets tighter only when that saves a whole page.
  const least = attempt(...TIGHT[TIGHT.length - 1]);
  if (least === pages) return { made, pages: attempt(1) };
  for (const [gap, size] of TIGHT) if (attempt(gap, size) === least) break;
  return { made, pages: least };
}

let turn: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Request>) => {
  // One at a time: they share the same engine.
  turn = turn.then(async () => {
    try {
      const { made, pages } = await lay(data.job);
      if (data.kind === "pdf") {
        const bytes = made.pdf();
        send({ id: data.id, done: bytes }, [bytes.buffer]);
      } else {
        const drawn: Drawn = Array.from({ length: pages }, (_, page) => made.svg(page));
        send({ id: data.id, done: drawn });
      }
    } catch (error) {
      console.error(error);
      send({ id: data.id, failed: String(error) });
    }
  });
};
