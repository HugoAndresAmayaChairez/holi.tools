/** Decisions about archives that need no browser. */

export interface Entry {
  /** Place in the archive. */
  id: number;
  /** Clean path, with / between folders. */
  path: string;
  /** Exactly as the archive says it. */
  raw: string;
  /** Unknown in some formats. */
  size: number | null;
  packed: number;
  date: number | null;
  folder: boolean;
  /** Points to another file instead of having content. */
  link: boolean;
  locked: boolean;
}
export interface Listing {
  format: string;
  entries: Entry[];
  /** Everything is one block, so getting one file means reading the ones before it. */
  solid: boolean;
  /** A part of the archive that was not given. */
  missing: string;
  damaged: boolean;
}
export type Trouble = "password" | "missing" | "damaged" | "unknown" | "space" | "memory" | "unreadable";

/** Without the pieces that could lead out of the folder where it is saved. */
export const cleanPath = (path: string): string =>
  path.split(/[\\/]/).filter((part) => part && part !== "." && part !== "..").join("/");

/** Names a selection list cannot carry as they are. */
const isOdd = (raw: string): boolean => /^\s|\s$|^["-]|"$|[\uFFFD\uE000-\uF8FF\n\r]|^\/|(^|\/)\.\.?(\/|$)|\\/.test(raw);
/** Paths to ask 7-Zip for, or null when it is better to get everything. */
export function selection(wanted: Entry[], all: Entry[]): string[] | null {
  if (wanted.length > 3000 || wanted.length === all.filter((entry) => !entry.folder).length) return null;
  return wanted.some(({ raw }) => isOdd(raw)) ? null : wanted.map(({ raw }) => raw);
}

const NAMES: Record<string, string> = { zip: "ZIP", "7z": "7z", rar: "RAR", rar5: "RAR", tar: "TAR", gzip: "GZ", bzip2: "BZ2", xz: "XZ", zstd: "ZST", iso: "ISO", udf: "ISO", cab: "CAB", dmg: "DMG" };
/** Read what `7z l -slt` prints. `name` is used by formats that hold one file and do not say its name. */
export function parse(out: string[], errors: string[], name: string): Listing {
  const start = out.indexOf("----------");
  const facts = start < 0 ? out : out.slice(0, start);
  const about = (key: string) => facts.filter((line) => line.startsWith(`${key} = `)).pop()?.slice(key.length + 3) ?? "";
  const entries: Entry[] = [];
  let now: Record<string, string> = {};
  const close = () => {
    if (!Object.keys(now).length) return;
    const raw = now.Path ?? inner(name);
    const mode = now.Attributes ?? "";
    const folder = now.Folder === "+" || /^D/.test(mode);
    if (folder && !cleanPath(raw)) {
      // "./", the folder where a TAR was made.
      now = {};
      return;
    }
    entries.push({
      id: entries.length,
      raw,
      path: cleanPath(raw) || "_",
      size: now.Size ? Number(now.Size) : null,
      packed: Number(now["Packed Size"] || 0),
      date: now.Modified ? when(now.Modified) : null,
      folder,
      link: !folder && (!!now["Symbolic Link"] || /(^|\s)l[r-][w-]/.test(mode)),
      locked: now.Encrypted === "+",
    });
    now = {};
  };
  if (start >= 0) {
    for (let at = start + 1; at < out.length; at++) {
      const line = out[at];
      if (!line) close();
      else {
        const cut = line.indexOf(" =");
        // What follows a line break inside a comment is not a fact.
        if (cut > 0 && !(line.slice(0, cut) in now)) now[line.slice(0, cut)] = line.slice(cut + 3);
      }
    }
    close();
  }
  const said = [...facts, ...errors].join("\n");
  const type = about("Type").toLowerCase();
  return {
    format: NAMES[type] ?? about("Type"),
    entries,
    solid: about("Solid") === "+",
    missing: /Missing volume : (.+)/.exec(said)?.[1] ?? "",
    damaged: /Unexpected end|Headers Error|Data Error|CRC Failed|Is not archive|Unavailable data/i.test(said),
  };
}
function when(text: string): number | null {
  const found = /^(\d+)-(\d+)-(\d+) (\d+):(\d+):(\d+)/.exec(text);
  if (!found) return null;
  const [year, month, ...rest] = found.slice(1).map(Number);
  // 1980 is what ZIP writes when nobody told it the date.
  return year <= 1980 ? null : new Date(year, month - 1, rest[0], rest[1], rest[2], rest[3]).getTime();
}

/** Why a job failed, from what 7-Zip printed. */
export function trouble(errors: string[], name = "", listing = false): Trouble {
  const said = errors.join("\n");
  if (/wrong password|encrypted archive/i.test(said)) return "password";
  if (/^TAPE/m.test(said)) return "space";
  // This 7-Zip cannot catch its own errors, so it stops dead both when a ZIP is cut short and when memory runs out.
  // Reading the list needs almost no memory: there it is the archive.
  if (listing && /^CRASH/m.test(said) && !/OOM/.test(said)) return /\.0*1$/.test(name) ? "missing" : "damaged";
  if (/^CRASH|can't allocate|not enough memory|memory limit/im.test(said)) return "memory";
  if (/Missing volume/.test(said) || (/\.0*1$/.test(name) && /Unexpected end/.test(said))) return "missing";
  if (/Unexpected end|Data Error|CRC Failed|Headers Error/.test(said)) return "damaged";
  return "unknown";
}

/* ---------- names ---------- */
const ARCHIVE = /\.(zipx?|rar|7z|tar|t?gz|tgz|t?bz2?|txz|xz|t?zst|lzma|lz|cab|iso|img|arj|lzh|lha|dmg|wim|cpio|rpm|deb|xar|pkg|jar|apk|ipa|xpi|z|\d{3}|r\d\d|z\d\d)$/i;
export const isArchive = (name: string): boolean => ARCHIVE.test(name);
/** Formats that hold one file, almost always a TAR with the rest. */
export const isWrap = ({ format, entries }: Listing): boolean => /^(GZ|BZ2|XZ|ZST|lzma|Z)$/i.test(format) && entries.length === 1;

/** What a compressed single file is called once open: "a.tar.gz" and "a.tgz" hold "a.tar". */
export function inner(name: string): string {
  if (/\.(tgz|tbz2?|txz|tzst|taz)$/i.test(name)) return name.replace(/\.[^.]+$/, ".tar");
  return name.replace(/\.(gz|bz2?|xz|zst|lzma|lz|z)$/i, "") || name;
}
/** Name for what comes out: "fotos.part1.rar" and "fotos.zip.001" give "fotos". */
export const baseName = (name: string): string =>
  name.replace(/\.\d{3}$/, "").replace(/\.part\d+(?=\.rar$)/i, "").replace(/(\.tar)?\.[^.]{1,5}$/i, "") || name;

/** Put the parts of a split archive together; every other file goes alone. */
export function group<T extends { name: string }>(files: T[]): { first: T; parts: T[] }[] {
  const packs = new Map<string, { file: T; order: number }[]>();
  files.forEach((file, at) => {
    const name = file.name.toLowerCase();
    let key = `${at}/`;
    let order = 0;
    let found: RegExpExecArray | null;
    if ((found = /^(.*)\.part(\d+)\.rar$/.exec(name))) [key, order] = [`part ${found[1]}`, Number(found[2])];
    else if ((found = /^(.*)\.(\d{3})$/.exec(name))) [key, order] = [`split ${found[1]}`, Number(found[2])];
    else if ((found = /^(.*)\.(rar|r\d\d)$/.exec(name))) [key, order] = [`rar ${found[1]}`, found[2] === "rar" ? -1 : Number(found[2].slice(1))];
    else if ((found = /^(.*)\.(zip|z\d\d)$/.exec(name))) [key, order] = [`zip ${found[1]}`, found[2] === "zip" ? -1 : Number(found[2].slice(1))];
    const pack = packs.get(key) ?? [];
    // Two files with the same name from different folders are not parts of each other.
    if (pack.some((item) => item.order === order)) packs.set(`${at}/`, [{ file, order }]);
    else packs.set(key, [...pack, { file, order }]);
  });
  return [...packs.values()].map((pack) => {
    const parts = pack.sort((a, b) => a.order - b.order).map(({ file }) => file);
    return { first: parts[0], parts };
  });
}

/* ---------- making one ---------- */
export type Format = "zip" | "7z";
export type Level = "none" | "normal" | "max";
export interface Recipe {
  format: Format;
  level: Level;
  password: string;
  /** Lock the names too; only 7z can. */
  hide: boolean;
  /** Bytes of each part, or 0. */
  part: number;
}
/** ZIP only takes passwords with plain letters, digits and signs; 7z takes any. */
export const wordFits = (format: Format, word: string): boolean => format === "7z" || /^[ -~]{0,99}$/.test(word);
/** Kinds that are already compressed: pressing them again costs time and gains nothing. */
const TIGHT = /\.(jpe?g|webp|heic|heif|avif|gif|mp4|m4v|mov|mkv|webm|avi|wmv|mp3|m4a|aac|ogg|opus|flac|zipx?|rar|7z|t?gz|bz2|xz|zst|docx|xlsx|pptx|odt|ods|epub|apk|jar)$/i;
export const isTight = (name: string): boolean => TIGHT.test(name);

/** Runs of 7-Zip that make the archive: what can shrink first, then what cannot, just stored. */
export function passes(paths: string[], { format, level, password, hide, part }: Recipe): { args: string[]; paths: string[] }[] {
  const press = level === "max" ? "-mx=9" : "-mx=5";
  const fixed = [
    `-t${format}`,
    ...(password ? [`-p${password}`] : []),
    ...(password && format === "zip" ? ["-mem=AES256"] : []),
    ...(password && format === "7z" && hide ? ["-mhe=on"] : []),
    ...(format === "zip" ? ["-mcu=on"] : []),
    ...(part ? [`-v${part}b`] : []),
  ];
  if (level === "none") return [{ args: [...fixed, "-mx=0"], paths }];
  const tight = paths.filter(isTight);
  const loose = paths.filter((path) => !isTight(path));
  if (!loose.length) return [{ args: [...fixed, "-mx=0"], paths }];
  // Archives in parts cannot take more files later.
  if (!tight.length || part) return [{ args: [...fixed, press], paths }];
  return [{ args: [...fixed, press], paths: loose }, { args: [...fixed, "-mx=0"], paths: tight }];
}
/** Give every file its own path; the second "a.txt" becomes "a (2).txt". */
export function unique(paths: string[]): string[] {
  const used = new Set<string>();
  return paths.map((path) => {
    let name = path;
    for (let copy = 2; used.has(name.toLowerCase()); copy++) name = path.replace(/(\.[^./]+)?$/, ` (${copy})$1`);
    used.add(name.toLowerCase());
    return name;
  });
}
/** A name that Windows, Mac and Linux accept, keeping accents. */
export const safeName = (text: string): string =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 120);
