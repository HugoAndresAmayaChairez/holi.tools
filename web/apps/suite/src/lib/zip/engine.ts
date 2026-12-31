import SevenZip from "sevenzip-wasm";

/**
 * 7-Zip, compiled to WebAssembly, working on files that never sit whole in
 * memory: it reads from sources and writes to one tape, in the order it needs.
 */
export interface Source {
  size: number;
  /** When it was last changed, in milliseconds. */
  date: number;
  read(at: number, length: number): Uint8Array;
}
/** Where everything 7-Zip writes goes, one piece after another. */
export interface Tape {
  write(data: Uint8Array, at: number): void;
  read(at: number, length: number): Uint8Array;
}
/** Part of a file: where it begins in the file, where it is on the tape and how long it is. */
export interface Piece {
  at: number;
  place: number;
  length: number;
}
export interface Made {
  path: string;
  size: number;
  date: number;
  pieces: Piece[];
}
export interface Outcome {
  code: number;
  out: string[];
  errors: string[];
  /** In the order they were written. */
  made: Made[];
  /** Where the tape ends now. */
  end: number;
}
export interface Job {
  args: string[];
  /** Files placed in /in, with their folders. */
  give?: { path: string; source: Source }[];
  /** Folders without anything inside. */
  folders?: string[];
  /** An archive to add files to. */
  onto?: Made;
  /** Short lists that 7-Zip reads, placed in /list. */
  lists?: Record<string, string>;
  tape: Tape;
  /** Where to go on writing in a tape that already has something. */
  from?: number;
  /** Bytes read from the sources and bytes written so far. */
  moved?(read: number, wrote: number): void;
  /** For tests; the browser downloads it once. */
  engine?: () => Promise<WebAssembly.Module>;
}

interface Node {
  name: string;
  mode: number;
  mtime: number;
  parent: Node;
  contents: Record<string, Node>;
  node_ops: object;
  stream_ops: object;
  source?: Source;
  size: number;
  pieces: Piece[];
}
interface Stream {
  node: Node;
  position: number;
}
const FILE = 0o100666;
const KIND = 0o170000;
const kind = (node: Node) => node.mode & KIND;
const [INVALID, READ_ONLY, NO_SPACE] = [28, 69, 51];

/** Write into a file that may still have holes, filling them with new tape. Returns the new end of the tape. */
export function put(pieces: Piece[], tape: Tape, end: number, data: Uint8Array, at: number): number {
  let done = 0;
  while (done < data.length) {
    const here = at + done;
    // Nearly every write goes right after the last one, so look from the end.
    let next = pieces.length;
    while (next > 0 && pieces[next - 1].at > here) next--;
    const before = pieces[next - 1];
    const inside = before && here < before.at + before.length;
    const room = inside ? before.at + before.length - here : (pieces[next]?.at ?? Infinity) - here;
    const part = data.subarray(done, done + Math.min(room, data.length - done));
    if (inside) tape.write(part, before.place + here - before.at);
    else {
      tape.write(part, end);
      if (before && before.at + before.length === here && before.place + before.length === end) before.length += part.length;
      else pieces.splice(next, 0, { at: here, place: end, length: part.length });
      end += part.length;
    }
    done += part.length;
  }
  return end;
}
function take(pieces: Piece[], tape: Tape, at: number, length: number): Uint8Array {
  const data = new Uint8Array(length);
  for (const piece of pieces) {
    const from = Math.max(at, piece.at);
    const to = Math.min(at + length, piece.at + piece.length);
    if (from < to) data.set(tape.read(piece.place + from - piece.at, to - from), from - at);
  }
  return data;
}

/** What old Windows programs mean by the bytes from 128 up when a ZIP does not say. */
const OLD = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0";
export function words(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return Array.from(bytes, (byte) => (byte < 128 ? String.fromCharCode(byte) : OLD[byte - 128])).join("");
  }
}
/** Gathers the bytes that 7-Zip prints one by one into lines. */
function lines(say: (line: string) => void): (byte: number | null) => void {
  let line = new Uint8Array(512);
  let length = 0;
  return (byte) => {
    if (byte === null) return;
    if (byte === 10) {
      say(words(line.subarray(0, length)));
      length = 0;
      return;
    }
    if (length === line.length) {
      const longer = new Uint8Array(length * 2);
      longer.set(line);
      line = longer;
    }
    line[length++] = byte;
  };
}

export async function run(job: Job): Promise<Outcome> {
  const out: string[] = [];
  const errors: string[] = [];
  const { tape, engine } = job;
  const seven = await SevenZip({
    stdout: lines((line) => out.push(line)),
    stderr: lines((line) => errors.push(line)),
    // Nobody is there to answer: a question ends the job.
    stdin: () => null,
    ...(engine && {
      instantiateWasm: (imports: WebAssembly.Imports, ready: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) =>
        void engine().then(async (module) => ready(await WebAssembly.instantiate(module, imports), module)),
    }),
  });
  const { FS, MEMFS } = seven;
  let end = job.from ?? 0;
  let read = 0;

  const fileNode = {
    getattr(node: Node) {
      return { ...MEMFS.node_ops.getattr(node), size: node.size, blocks: Math.ceil(node.size / 4096) };
    },
    setattr(node: Node, { size, ...rest }: { size?: number }) {
      MEMFS.node_ops.setattr(node, rest);
      if (size === undefined) return;
      if (node.source) throw new FS.ErrnoError(READ_ONLY);
      node.size = size;
      node.pieces = node.pieces.filter((piece) => piece.at < size);
      const last = node.pieces.at(-1);
      if (last) last.length = Math.min(last.length, size - last.at);
    },
  };
  const fileStream = {
    read({ node }: Stream, into: Int8Array, offset: number, length: number, at: number) {
      const size = Math.min(length, node.size - at);
      if (size <= 0) return 0;
      into.set(node.source ? node.source.read(at, size) : take(node.pieces, tape, at, size), offset);
      if (node.source) {
        read += size;
        job.moved?.(read, end);
      }
      return size;
    },
    write({ node }: Stream, from: Int8Array, offset: number, length: number, at: number) {
      if (node.source) throw new FS.ErrnoError(READ_ONLY);
      try {
        end = put(node.pieces, tape, end, new Uint8Array(from.buffer, from.byteOffset + offset, length), at);
      } catch (error) {
        errors.push(`TAPE ${error instanceof Error ? error.name : ""}`);
        throw new FS.ErrnoError(NO_SPACE);
      }
      node.size = Math.max(node.size, at + length);
      node.mtime = Date.now();
      job.moved?.(read, end);
      return length;
    },
    llseek({ node, position }: Stream, offset: number, whence: number) {
      const to = offset + (whence === 1 ? position : whence === 2 ? node.size : 0);
      if (to < 0) throw new FS.ErrnoError(INVALID);
      return to;
    },
  };
  // Folders stay as they are; every file made from here on lives on the tape.
  const born: Node[] = [];
  const create = MEMFS.createNode;
  MEMFS.createNode = (parent: Node, name: string, mode: number, dev: number): Node => {
    const node: Node = create(parent, name, mode, dev);
    if ((mode & KIND) === (FILE & KIND)) Object.assign(node, { node_ops: fileNode, stream_ops: fileStream, size: 0, pieces: [] });
    born.push(node);
    return node;
  };
  FS.mkdir("/in");
  FS.mkdir("/out");
  FS.mkdir("/list");
  for (const folder of job.folders ?? []) FS.mkdirTree(`/in/${folder}`);
  const parents = new Map<string, Node>();
  for (const { path, source } of job.give ?? []) {
    const cut = path.lastIndexOf("/");
    const folder = `/in/${path.slice(0, cut + 1)}`;
    if (!parents.has(folder)) {
      FS.mkdirTree(folder);
      parents.set(folder, FS.lookupPath(folder).node);
    }
    const node = MEMFS.createNode(parents.get(folder)!, path.slice(cut + 1), FILE, 0);
    Object.assign(node, { source, size: source.size, mtime: source.date });
  }
  if (job.onto) {
    const node = MEMFS.createNode(FS.lookupPath("/out").node, job.onto.path, FILE, 0);
    Object.assign(node, { size: job.onto.size, pieces: job.onto.pieces });
  }
  for (const [name, text] of Object.entries(job.lists ?? {})) FS.writeFile(`/list/${name}`, text);
  FS.chdir("/in");
  let code: number;
  try {
    // One thread: this build has no others, and asking for them ends in a crash.
    const [command, ...rest] = job.args;
    code = seven.callMain([command, "-mmt=off", ...rest]) ?? 0;
  } catch (error) {
    // The engine stops this way when it asks for more memory than there is.
    errors.push(`CRASH ${String(error)}`);
    code = 8;
  }

  const top: Node = FS.lookupPath("/out").node;
  const made = born.flatMap((node): Made[] => {
    if (kind(node) !== (FILE & KIND)) return [];
    let path = "";
    let at = node;
    for (; at !== top; at = at.parent) {
      // Erased or replaced on the way, or not a result.
      if (at.parent === at || at.parent.contents[at.name] !== at) return [];
      path = path ? `${at.name}/${path}` : at.name;
    }
    return [{ path, size: node.size, date: +node.mtime, pieces: node.pieces }];
  });
  return { code, out, errors, made, end };
}
