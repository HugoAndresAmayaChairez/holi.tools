/** Downloads a model in parts and keeps it, so the second time it opens at once and works offline. */
const SHELF = "holi-voice";
/** Size of every part but the last, as voicemodels.mjs cuts them. */
const PART = 20 * 1024 * 1024;
type Parts = Record<string, { size: number; parts: string[] }>;

/** Half a file must never be kept: it would fail again every time. */
function whole(url: string, data: ArrayBuffer, size?: number): boolean {
  if (size !== undefined) return data.byteLength === size;
  if (!url.endsWith(".json")) return data.byteLength > 0;
  try {
    JSON.parse(new TextDecoder().decode(data));
    return true;
  } catch {
    return false;
  }
}

async function kept(url: string, seen: (bytes: number) => void, size?: number): Promise<ArrayBuffer> {
  const shelf = await caches.open(SHELF).catch(() => null);
  const old = await shelf?.match(url);
  if (old) {
    const data = await old.arrayBuffer();
    if (whole(url, data, size)) {
      seen(data.byteLength);
      return data;
    }
    await shelf?.delete(url);
  }
  for (let attempt = 0; ; attempt++) {
    let got = 0;
    try {
      const answer = await fetch(url);
      if (!answer.ok || !answer.body) throw new Error(`${url}: ${answer.status}`);
      const pieces: Uint8Array<ArrayBuffer>[] = [];
      const reader = answer.body.getReader();
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        pieces.push(next.value);
        got += next.value.length;
        seen(next.value.length);
      }
      const data = await new Blob(pieces).arrayBuffer();
      if (!whole(url, data, size)) throw new Error(`${url}: incomplete`);
      // A full disk only means downloading again another day.
      await shelf?.put(url, new Response(data.slice(0))).catch(() => undefined);
      return data;
    } catch (error) {
      seen(-got);
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 800 * 2 ** attempt));
    }
  }
}

/** A `fetch` that knows how to join the parts of the model in `base`. */
export async function fetchModel(base: string, progress: (done: number, total: number) => void): Promise<typeof fetch> {
  const list = JSON.parse(new TextDecoder().decode(await kept(`${base}parts.json`, () => undefined))) as Parts;
  const total = Object.values(list).reduce((sum, file) => sum + file.size, 0);
  let done = 0;
  const seen = (bytes: number) => progress((done += bytes), total);
  return async (input) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input, location.href);
    const name = pathname.slice(base.length);
    const file = list[name];
    if (!file) {
      try {
        return new Response(await kept(pathname, () => undefined));
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    const all = new Uint8Array(file.size);
    let at = 0;
    // One after another: each joins and leaves memory before the next.
    for (const part of file.parts) {
      const data = new Uint8Array(await kept(base + part, seen, Math.min(PART, file.size - at)));
      all.set(data, at);
      at += data.length;
    }
    if (at !== file.size) throw new Error(`${name}: incomplete`);
    return new Response(all, { headers: { "content-length": String(at) } });
  };
}

/** Whether the heavy part is already here, to say it before the click. */
export async function hasModel(folder: string): Promise<boolean> {
  try {
    const shelf = await caches.open(SHELF);
    const list = await shelf.match(`/models/voice/${folder}/parts.json`);
    if (!list) return false;
    const files = Object.values((await list.json()) as Parts).flatMap((file) => file.parts);
    return (await Promise.all(files.map((part) => shelf.match(`/models/voice/${folder}/${part}`)))).every(Boolean);
  } catch {
    return false;
  }
}
