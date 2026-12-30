import { inspect } from "./inspect";

self.onmessage = async ({ data }: MessageEvent<{ id: string; file: File }>) => {
  self.postMessage({ id: data.id, report: await inspect(data.file) });
};
