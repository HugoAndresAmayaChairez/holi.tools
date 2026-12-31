import wasm from "sevenzip-wasm/sevenzip-wasm.wasm?url";
import { zipBlobs, ZIP_LIMIT } from "../video/zip";
import { ArchiveError, cut, type Answer, type Ask, type Extracted, type Item, type Reply } from "./ask";
import { run, type Outcome, type Source, type Tape } from "./engine";
import { cleanPath, isTight, parse, passes, trouble } from "./plan";

/* Only workers have these, and the types of the site are those of a page. */
declare class FileReaderSync {
  readAsArrayBuffer(blob: Blob): ArrayBuffer;
}
interface SyncHandle {
  read(data: Uint8Array, options: { at: number }): number;
  write(data: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}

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
  /** Close it and give everything written. */
  done(): Promise<Blob>;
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
      return whole;
    },
  };
}
/** Small results stay in memory; big ones go to the private disk of this browser. */
async function reelFor(size: number | null, page: string): Promise<Reel> {
  if (size !== null && size < SMALL) return memoryReel();
  const { quota = Infinity, usage = 0 } = (await navigator.storage?.estimate?.()) ?? {};
  if ((size ?? 0) > quota - usage) throw new ArchiveError("space");
  let handle: FileSystemFileHandle;
  let disk: SyncHandle;
  try {
    const root = await navigator.storage.getDirectory();
    const folder = await (await root.getDirectoryHandle("holi-zip", { create: true })).getDirectoryHandle(page, { create: true });
    handle = await folder.getFileHandle(crypto.randomUUID(), { create: true });
    disk = await (handle as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }).createSyncAccessHandle();
  } catch (error) {
    // Private windows may have no disk.
    console.error(error);
    return memoryReel();
  }
  return {
    write(data, at) {
      for (let done = 0; done < data.length; ) {
        const wrote = disk.write(data.subarray(done), { at: at + done });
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
      return handle.getFile();
    },
  };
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
    if (!listing.entries.length && code) throw new ArchiveError(trouble(errors, first.name, true), listing.missing);
    if (listing.damaged && trouble([...out, ...errors], first.name) === "password") throw new ArchiveError("password");
    return { listing };
  }
  const reel = await reelFor(what.size, page);
  const pick = what.paths ? ["-i@/list/pick"] : [];
  let done: Outcome;
  let whole: Blob;
  try {
    done = await run({
      args: ["x", ...common, "-aou", "-o/out", "-scsUTF-8", ...pick, "--", first.name],
      give, tape: reel, moved, engine, lists: { pick: (what.paths ?? []).join("\n") },
    });
  } finally {
    whole = await reel.done();
  }
  const { code, errors, made } = done;
  const why = code ? trouble(errors, first.name) : null;
  // A result cut short by lack of space or a wrong password is not a result.
  if (why && (why !== "damaged" && why !== "missing" || !made.some((file) => file.size))) {
    throw new ArchiveError(why, /Missing volume : (.+)/.exec(errors.join("\n"))?.[1]);
  }
  const bad = errors.flatMap((line) => /^ERROR: [^:]+ : (.+)$/.exec(line)?.[1] ?? []).map(cleanPath);
  return { whole, files: made, bad };
}

/** What each item holds. Cuts of a small whole are read once, all together. */
async function contents(files: Item[], wholes: Blob[]): Promise<Map<string, { blob: Blob | Uint8Array<ArrayBuffer>; size: number; date: number }>> {
  const held = await Promise.all(wholes.map(async (whole) => (whole.size < SMALL ? new Uint8Array(await whole.arrayBuffer()) : null)));
  return new Map(files.map((item) => {
    if ("file" in item) return [item.path, { blob: item.file, size: item.file.size, date: item.file.lastModified }];
    const { size, date, pieces } = item.cut;
    const bytes = held[item.whole];
    const [piece] = pieces;
    const simple = !!bytes && pieces.length === 1 && piece.length === size;
    return [item.path, { blob: simple ? bytes.subarray(piece.place, piece.place + size) : cut(wholes[item.whole], item.cut, item.path), size, date }];
  }));
}
async function pack({ files, wholes = [], name, recipe }: Extract<Ask, { do: "pack" }>, page: string, moved: (read: number, wrote: number) => void): Promise<Extracted> {
  const sources = await contents(files, wholes);
  const total = [...sources.values()].reduce((sum, { size }) => sum + size, 0);
  const plain = recipe.format === "zip" && recipe.level !== "max" && !recipe.password && !recipe.part;
  if (plain && total < ZIP_LIMIT * 0.98 && files.length < 65_000 && "CompressionStream" in self) {
    // The browser's own compressor is several times faster, and photos and videos are not even copied.
    const blob = await zipBlobs(
      [...sources].map(([path, { blob, date }]) => ({ name: path, blob, date, press: recipe.level === "normal" && !isTight(path) })),
      undefined,
      (read) => moved(read, 0),
    );
    return { whole: blob, files: [{ path: name, size: blob.size, date: Date.now(), pieces: [{ at: 0, place: 0, length: blob.size }] }], bad: [] };
  }
  const reel = await reelFor(total, page);
  let last: Outcome | undefined;
  let whole: Blob;
  let before = 0;
  try {
    for (const { args, paths } of passes([...sources.keys()], recipe)) {
      last = await run({
        args: ["a", "-y", "-bd", ...args, "--", `/out/${name}`, "*"],
        give: paths.map((path) => {
          const { blob, date } = sources.get(path)!;
          return { path, source: sourceOf(blob instanceof Blob ? blob : new Blob([blob]), date) };
        }),
        onto: last?.made[0],
        from: last?.end,
        tape: reel, engine,
        moved: (read, wrote) => moved(before + read, wrote),
      });
      if (last.code) throw new ArchiveError(trouble(last.errors));
      before += paths.reduce((sum, path) => sum + sources.get(path)!.size, 0);
    }
  } finally {
    whole = await reel.done();
  }
  const { made } = last!;
  // Everything fit in one part, so it is a whole archive.
  if (made.length === 1) made[0].path = name;
  return { whole, files: made, bad: [] };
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
    // Files that moved or changed after they were chosen; streams only say "network error".
    const gone = error instanceof DOMException ? /^Not(Readable|Found)Error$/.test(error.name) : error instanceof TypeError && /network|load failed|input stream/i.test(error.message);
    post({ at, trouble: error instanceof RangeError ? "memory" : gone ? "unreadable" : "unknown" });
  }
};
