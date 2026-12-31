import wasm from "sevenzip-wasm/sevenzip-wasm.wasm?url";
import { zipBlobs, ZIP_LIMIT } from "../video/zip";
import { ArchiveError, type Answer, type Ask, type Extracted, type Reply } from "./ask";
import { run, type Made, type Outcome, type Source, type Tape } from "./engine";
import { cleanPath, isTight, parse, passes, trouble } from "./plan";

const post = (reply: Reply) => postMessage(reply);

let compiled: Promise<WebAssembly.Module> | undefined;
const engine = () =>
  (compiled ??= fetch(wasm).then(async (answer) => {
    if (!answer.ok) throw new Error(`Engine: ${answer.status}`);
    return WebAssembly.compile(await answer.arrayBuffer());
  }).catch((error) => {
    compiled = undefined;
    throw error;
  }));

/* ---------- reading what the person chose ---------- */
const AHEAD = 1 << 19;
function sourceOf(file: Blob, date = 0): Source {
  const reader = new FileReaderSync();
  const load = (from: number, to: number) => new Uint8Array(reader.readAsArrayBuffer(file.slice(from, to)));
  let kept = new Uint8Array(0);
  let start = 0;
  return {
    size: file.size,
    date,
    read(at, length) {
      if (length >= AHEAD) return load(at, at + length);
      if (at < start || at + length > start + kept.length) {
        kept = load(at, at + AHEAD);
        start = at;
      }
      return kept.subarray(at - start, at - start + length);
    },
  };
}

/* ---------- writing what comes out ---------- */
interface Reel extends Tape {
  /** Close it and give a way to cut files from it. */
  done(): Promise<(place: number, length: number) => Blob>;
}
const SMALL = 48e6;
function memoryReel(): Reel {
  let data = new Uint8Array(1 << 16);
  let end = 0;
  return {
    write(from, at) {
      end = Math.max(end, at + from.length);
      if (at + from.length > data.length) {
        const more = new Uint8Array(Math.max(at + from.length, data.length * 2));
        more.set(data);
        data = more;
      }
      data.set(from, at);
    },
    read: (at, length) => data.slice(at, at + length),
    async done() {
      const whole = new Blob([data.subarray(0, end)]);
      data = new Uint8Array(0);
      return (place, length) => whole.slice(place, place + length);
    },
  };
}
/** Small results stay in memory; big ones go to the private disk of this browser. */
async function reelFor(size: number | null, page: string): Promise<Reel> {
  if (size !== null && size < SMALL) return memoryReel();
  const { quota = Infinity, usage = 0 } = (await navigator.storage?.estimate?.()) ?? {};
  if ((size ?? 0) > quota - usage) throw new ArchiveError("space");
  let handle: FileSystemFileHandle;
  let disk: FileSystemSyncAccessHandle;
  try {
    const root = await navigator.storage.getDirectory();
    const folder = await (await root.getDirectoryHandle("holi-zip", { create: true })).getDirectoryHandle(page, { create: true });
    handle = await folder.getFileHandle(crypto.randomUUID(), { create: true });
    disk = await handle.createSyncAccessHandle();
  } catch (error) {
    // Private windows may have no disk.
    console.error(error);
    return memoryReel();
  }
  return {
    write(data, at) {
      for (let done = 0; done < data.length; ) {
        const wrote = disk.write(data.subarray(done) as Uint8Array<ArrayBuffer>, { at: at + done });
        if (!wrote) throw new DOMException("Full", "QuotaExceededError");
        done += wrote;
      }
    },
    read(at, length) {
      const data = new Uint8Array(length);
      disk.read(data, { at });
      return data;
    },
    async done() {
      disk.flush();
      disk.close();
      const file = await handle.getFile();
      return (place, length) => file.slice(place, place + length);
    },
  };
}
const TYPES: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", bmp: "image/bmp", heic: "image/heic",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
  mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", opus: "audio/ogg", wav: "audio/wav", flac: "audio/flac", aac: "audio/aac",
  pdf: "application/pdf", zip: "application/zip", txt: "text/plain", csv: "text/csv",
};
/** A file made of the pieces it has on the tape. */
function cut({ size, date, pieces }: Made, path: string, slice: (place: number, length: number) => Blob): File {
  const parts: BlobPart[] = [];
  let at = 0;
  const blank = (to: number) => to > at && parts.push(new Uint8Array(to - at));
  for (const piece of pieces) {
    blank(piece.at);
    parts.push(slice(piece.place, piece.length));
    at = piece.at + piece.length;
  }
  blank(size);
  const name = path.slice(path.lastIndexOf("/") + 1);
  return new File(parts, name, { lastModified: date, type: TYPES[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "" });
}

/* ---------- jobs ---------- */
async function work(what: Ask, page: string, moved: (read: number, wrote: number) => void): Promise<Answer> {
  if (what.do === "pack") return pack(what, page, moved);
  const [first] = what.files;
  const give = what.files.map((file) => ({ path: file.name, source: sourceOf(file) }));
  // Dates and passwords in the arguments never leave this worker.
  const common = ["-y", "-bd", "-spd", `-p${what.password}`];
  if (what.do === "list") {
    const { code, out, errors } = await run({ args: ["l", "-slt", ...common, "--", first.name], give, tape: memoryReel(), engine });
    const listing = parse(out, errors, first.name);
    if (!listing.entries.length && code) throw new ArchiveError(trouble(errors, first.name), listing.missing);
    if (listing.damaged && trouble([...out, ...errors], first.name) === "password") throw new ArchiveError("password");
    return { listing };
  }
  const reel = await reelFor(what.size, page);
  const pick = what.paths ? ["-i@/list/pick"] : [];
  let done: Outcome;
  let slice: (place: number, length: number) => Blob;
  try {
    done = await run({
      args: ["x", ...common, "-aou", "-o/out", "-scsUTF-8", ...pick, "--", first.name],
      give, tape: reel, moved, engine, lists: { pick: (what.paths ?? []).join("\n") },
    });
  } finally {
    slice = await reel.done();
  }
  const { code, errors, made } = done;
  const why = code ? trouble(errors, first.name) : null;
  // A result cut short by lack of space or a wrong password is not a result.
  if (why && (why !== "damaged" && why !== "missing" || !made.some((file) => file.size))) {
    throw new ArchiveError(why, /Missing volume : (.+)/.exec(errors.join("\n"))?.[1]);
  }
  const bad = errors.flatMap((line) => /^ERROR: [^:]+ : (.+)$/.exec(line)?.[1] ?? []).map(cleanPath);
  return { files: made.map((file) => ({ path: file.path, file: cut(file, file.path, slice) })), bad };
}

async function pack({ files, name, recipe }: Extract<Ask, { do: "pack" }>, page: string, moved: (read: number, wrote: number) => void): Promise<Extracted> {
  const total = files.reduce((sum, { file }) => sum + file.size, 0);
  const plain = recipe.format === "zip" && recipe.level !== "max" && !recipe.password && !recipe.part;
  if (plain && total < ZIP_LIMIT * 0.98 && files.length < 65_000 && "CompressionStream" in self) {
    // The browser's own compressor is several times faster, and photos and videos are not even copied.
    const blob = await zipBlobs(
      files.map(({ path, file }) => ({ name: path, blob: file, date: file.lastModified, press: recipe.level === "normal" && !isTight(path) })),
      undefined,
      (read) => moved(read, 0),
    );
    return { files: [{ path: name, file: new File([blob], name, { type: "application/zip" }) }], bad: [] };
  }
  const reel = await reelFor(total, page);
  const sources = new Map(files.map(({ path, file }) => [path, file]));
  let last: Outcome | undefined;
  let slice: (place: number, length: number) => Blob;
  let before = 0;
  try {
    for (const { args, paths } of passes([...sources.keys()], recipe)) {
      last = await run({
        args: ["a", "-y", "-bd", ...args, "--", `/out/${name}`, "*"],
        give: paths.map((path) => ({ path, source: sourceOf(sources.get(path)!, sources.get(path)!.lastModified) })),
        onto: last?.made[0],
        from: last?.end,
        tape: reel, engine,
        moved: (read, wrote) => moved(before + read, wrote),
      });
      if (last.code) throw new ArchiveError(trouble(last.errors));
      before += paths.reduce((sum, path) => sum + sources.get(path)!.size, 0);
    }
  } finally {
    slice = await reel.done();
  }
  const { made } = last!;
  // Everything fit in one part, so it is a whole archive.
  if (made.length === 1) made[0].path = name;
  return { files: made.map((one) => ({ path: one.path, file: cut(one, one.path, slice) })), bad: [] };
}

self.onmessage = async ({ data: { at, page, what } }: MessageEvent<{ at: number; page: string; what: Ask }>) => {
  let told = 0;
  try {
    const answer = await work(what, page, (read, wrote) => {
      const now = performance.now();
      if (now - told < 80) return;
      told = now;
      post({ at, moved: { read, wrote } });
    });
    post({ at, answer });
  } catch (error) {
    if (error instanceof ArchiveError) return post({ at, trouble: error.trouble, missing: error.missing });
    console.error(error);
    post({ at, trouble: error instanceof RangeError ? "memory" : "unknown" });
  }
};
