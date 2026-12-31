import { LANG } from "../../lib/i18n";
import type { Answers, Ask } from "../../lib/lists/lists.worker";

let worker: Worker | null = null;
let last = 0;
const pending = new Map<number, { done(answer: unknown): void; fail(error: Error): void }>();
/** When the worker dies, what was open dies with it. */
export const broken: { tell: () => void } = { tell: () => undefined };

function start(): Worker {
  // The worker takes its language from its name, which the bundler wants written out.
  const made = LANG === "en"
    ? new Worker(new URL("../../lib/lists/lists.worker.ts", import.meta.url), { type: "module", name: "en" })
    : new Worker(new URL("../../lib/lists/lists.worker.ts", import.meta.url), { type: "module", name: "es" });
  made.onmessage = ({ data }) => {
    const one = pending.get(data.id);
    pending.delete(data.id);
    if ("failed" in data) one?.fail(new Error(data.failed));
    else one?.done(data.answer);
  };
  made.onerror = (event) => {
    console.error(event.message);
    made.terminate();
    worker = null;
    pending.forEach(({ fail }) => fail(new Error("stopped")));
    pending.clear();
    broken.tell();
  };
  return made;
}
export function ask<K extends Ask["kind"]>(question: Extract<Ask, { kind: K }>): Promise<Answers[K]> {
  worker ??= start();
  const id = ++last;
  return new Promise((resolve, reject) => {
    pending.set(id, { done: resolve as (answer: unknown) => void, fail: reject });
    worker!.postMessage({ id, ask: question });
  });
}
