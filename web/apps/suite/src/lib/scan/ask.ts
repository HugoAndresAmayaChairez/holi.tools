import type { Answers, Ask } from "./scan.worker";

/** A line to one background worker. It starts on first use and starts over if it breaks. */
export class Helper {
  private worker: Worker | null = null;
  private last = 0;
  private waiting = new Map<number, { done(answer: unknown): void; fail(error: Error): void }>();

  ask<K extends Ask["kind"]>(ask: Extract<Ask, { kind: K }>, moved: Transferable[] = []): Promise<Answers[K]> {
    const worker = (this.worker ??= this.start());
    const id = ++this.last;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { done: resolve as (answer: unknown) => void, fail: reject });
      worker.postMessage({ id, ask }, moved);
    });
  }
  stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.waiting.forEach(({ fail }) => fail(new Error("Stopped")));
    this.waiting.clear();
  }
  private start(): Worker {
    const worker = new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; answer: unknown; failed?: boolean }>) => {
      const one = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.failed) one?.fail(new Error("Scan job failed"));
      else one?.done(data.answer);
    };
    worker.onerror = (event) => {
      console.error(event.message);
      this.stop();
    };
    return worker;
  }
}
