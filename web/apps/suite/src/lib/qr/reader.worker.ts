import init, { decode_qr_image } from "@holi/wasm-qr-reader";

const ready = init();
self.onmessage = async ({ data }: MessageEvent<{ id: number; bytes: ArrayBuffer }>) => {
  let text: string | null = null;
  let failed = false;
  try {
    await ready;
  } catch {
    failed = true;
  }
  try {
    if (!failed) text = decode_qr_image(new Uint8Array(data.bytes));
  } catch {
    text = null;
  }
  self.postMessage({ id: data.id, text, failed });
};
