import type { Face } from "./faces";
import type { Mask } from "./matte";
import type { Subject } from "./plan";
import type { Answer, Ask, Portrait } from "./vision.worker";

export type { Portrait };
export type VisionError = "open" | "net" | "run";

let worker: Worker | null = null;
let last = 0;
type Reply = Exclude<Answer, { got: number }>;
const waiting = new Map<number, { done(reply: Reply): void; got?(part: number): void }>();
type Unsent = Ask extends infer Each ? (Each extends Ask ? Omit<Each, "id"> : never) : never;

function ask(job: Unsent, got?: (part: number) => void): Promise<Reply> {
  if (!worker) {
    worker = new Worker(new URL("./vision.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const who = waiting.get(data.id);
      if ("got" in data) return who?.got?.(data.got);
      waiting.delete(data.id);
      who?.done(data);
    };
    worker.onerror = (event) => {
      console.error(event.message);
      worker?.terminate();
      worker = null;
      const lost = [...waiting];
      waiting.clear();
      for (const [id, who] of lost) who.done({ id, error: "run" });
    };
  }
  const id = ++last;
  return new Promise((done) => {
    waiting.set(id, { done, got });
    worker!.postMessage({ ...job, id });
  });
}
class Failed extends Error {
  constructor(readonly why: VisionError) {
    super(why);
  }
}
export const whyOf = (error: unknown): VisionError => (error instanceof Failed ? error.why : "run");

/** Everything here runs on the person's device; only the models are downloaded. `got` tells how much, up to 100. */
export async function findFaces(file: Blob, got?: (part: number) => void): Promise<Face[]> {
  const reply = await ask({ job: "faces", file }, got);
  if ("faces" in reply) return reply.faces;
  throw new Failed("error" in reply ? reply.error : "run");
}
export async function findSubject(file: Blob, subject: Subject, light: boolean, got?: (part: number) => void): Promise<Mask> {
  const reply = await ask({ job: "mask", file, subject, light }, got);
  if ("mask" in reply) return reply.mask;
  throw new Failed("error" in reply ? reply.error : "run");
}
export async function findPortrait(file: Blob, got?: (part: number) => void): Promise<Portrait> {
  const reply = await ask({ job: "portrait", file }, got);
  if ("portrait" in reply) return reply.portrait;
  throw new Failed("error" in reply ? reply.error : "run");
}
