import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { zipBlobs } from "../video/zip";
import { put, run, words, type Made, type Outcome, type Piece, type Source, type Tape } from "./engine";
import { FIXTURES } from "./fixtures";
import { baseName, cleanPath, group, inner, isArchive, isWrap, parse, passes, safeName, selection, trouble, unique, wordFits, type Recipe } from "./plan";

const compiled = readFile(createRequire(import.meta.url).resolve("sevenzip-wasm/sevenzip-wasm.wasm")).then((code) => WebAssembly.compile(code));
const engine = () => compiled;
const bytes = (name: string) => Uint8Array.from(Buffer.from(FIXTURES[name], "base64"));
const source = (data: Uint8Array, date = 0): Source => ({ size: data.length, date, read: (at, length) => data.subarray(at, at + length) });
function reel(): Tape {
  let data = new Uint8Array(1000);
  return {
    write(from, at) {
      if (at + from.length > data.length) {
        const more = new Uint8Array((at + from.length) * 2);
        more.set(data);
        data = more;
      }
      data.set(from, at);
    },
    read: (at, length) => data.slice(at, at + length),
  };
}
const content = (made: Made, tape: Tape) => {
  const data = Buffer.alloc(made.size);
  for (const { at, place, length } of made.pieces) data.set(tape.read(place, length), at);
  return data;
};
const giveAll = (names: string[]) => names.map((path) => ({ path, source: source(bytes(path)) }));
async function list(names: string[], password = "") {
  const { out, errors, code } = await run({ args: ["l", "-slt", "-y", "-bd", "-spd", `-p${password}`, "--", names[0]], give: giveAll(names), tape: reel(), engine });
  return { listing: parse(out, errors, names[0]), errors, code };
}
async function extract(names: string[], password = "", pick?: string[]) {
  const tape = reel();
  const result = await run({
    args: ["x", "-y", "-bd", "-spd", `-p${password}`, "-aou", "-o/out", "-scsUTF-8", ...(pick ? ["-i@/list/pick"] : []), "--", names[0]],
    give: giveAll(names), lists: { pick: (pick ?? []).join("\n") }, tape, engine,
  });
  return { ...result, tape };
}
const files = (listing: ReturnType<typeof parse>) => listing.entries.filter((entry) => !entry.folder && !entry.link);

describe("opening", () => {
  it.each([0.1, 0.5, 0.99])("says that a ZIP cut at %s is damaged, not that memory ran out", async (part) => {
    const whole = bytes("aes.zip");
    const give = [{ path: "a.zip", source: source(whole.slice(0, whole.length * part)) }];
    const { errors, code } = await run({ args: ["l", "-slt", "-y", "-p", "--", "a.zip"], give, tape: reel(), engine });
    expect(code).not.toBe(0);
    expect(trouble(errors, "a.zip", true)).toBe("damaged");
    expect(trouble(errors, "a.zip.001", true)).toBe("missing");
    expect(trouble(errors, "a.zip")).toBe("memory");
  });
  it.each([
    [["rar5.rar"], "", "RAR"],
    [["solid.rar"], "", "RAR"],
    [["locked.rar"], "secreto", "RAR"],
    [["hidden.rar"], "secreto", "RAR"],
    [["vol.part1.rar", "vol.part2.rar"], "", "RAR"],
    [["seven.7z"], "", "7z"],
    [["hidden.7z"], "secreto", "7z"],
    [["split.7z.001", "split.7z.002"], "", "7z"],
    [["aes.zip"], "secreto", "ZIP"],
  ])("reads %s", async (names, password, format) => {
    const { listing } = await list(names, password);
    expect(listing.format).toBe(format);
    expect(files(listing).map(({ path }) => path).sort()).toEqual(["Viaje/año nuevo.txt", "Viaje/notas.txt", "Viaje/vacío.txt", "azar.bin", "leeme.md"]);
    expect(listing).toMatchObject({ missing: "", damaged: false });
    const { code, made, tape } = await extract(names, password);
    expect(code).toBe(0);
    // The page pairs what comes out with the list by order.
    expect(made.map(({ path, size }) => [path, size])).toEqual(files(listing).map(({ path, size }) => [path, size]));
    expect(content(made.find(({ path }) => path === "Viaje/notas.txt")!, tape).toString()).toBe("Día de montaña\n");
    const one = await extract(names, password, ["Viaje/año nuevo.txt"]);
    expect(one.made.map(({ path }) => path)).toEqual(["Viaje/año nuevo.txt"]);
    expect(content(one.made[0], one.tape).toString()).toBe("año nuevo");
  });
  it("reads RAR 4 with Japanese names", async () => {
    const { listing } = await list(["rar4.rar"]);
    expect(files(listing).map(({ path }) => path)).toContain("abcdefghijklmnopqrsテスト.txt");
    expect((await extract(["rar4.rar"])).code).toBe(0);
  });
  it("opens the TAR inside a compressed one", async () => {
    const { listing } = await list(["wrapped.tar.xz"]);
    expect(isWrap(listing)).toBe(true);
    expect(listing.entries[0].path).toBe("wrapped.tar");
    const { made } = await extract(["wrapped.tar.xz"]);
    expect(made).toHaveLength(1);
  });
  it("reads accents from old Windows ZIPs", async () => {
    const { listing } = await list(["cp850.zip"]);
    expect(listing.entries.map(({ path }) => path)).toEqual(["Año cp850.txt", "Año utf8.txt"]);
    expect(words(Uint8Array.of(0xa4, 0xa2))).toBe("ñó");
  });
  it("keeps files inside the folder, and both of two with one name", async () => {
    const { listing } = await list(["slip.zip"]);
    expect(listing.entries.map(({ path }) => path)).toEqual(["malo.txt", "abs.txt", "dup.txt", "dup.txt"]);
    expect(selection(listing.entries.slice(0, 1), listing.entries)).toBeNull();
    expect((await extract(["slip.zip"])).made.map(({ path }) => path)).toEqual(["malo.txt", "abs.txt", "dup.txt", "dup_1.txt"]);
  });
  it("says what is wrong", async () => {
    for (const name of ["hidden.rar", "hidden.7z"]) for (const word of ["", "mal"]) expect(trouble((await list([name], word)).errors)).toBe("password");
    for (const name of ["locked.rar", "aes.zip"]) {
      const { listing } = await list([name]);
      expect(files(listing).every(({ locked }) => locked)).toBe(true);
      for (const word of ["mal", "ñandú"]) expect(trouble((await extract([name], word)).errors)).toBe("password");
    }
    expect((await list(["vol.part1.rar"])).listing.missing).toBe("vol.part2.rar");
    expect(trouble((await extract(["vol.part1.rar"])).errors)).toBe("missing");
    expect(trouble((await list(["split.7z.001"])).errors, "split.7z.001")).toBe("missing");
    expect((await list(["cut.rar"])).listing.damaged).toBe(true);
    expect(trouble((await extract(["cut.rar"])).errors)).toBe("damaged");
  });
});

describe("making", () => {
  let seed = 7;
  const noise = Uint8Array.from({ length: 30_000 }, () => (seed = (seed * 48271) % 2147483647) >> 8);
  const texts: Record<string, Buffer> = {
    "Viaje/año.txt": Buffer.from("hola ".repeat(4000)),
    "Viaje/foto.jpg": Buffer.from(noise),
    ".oculto": Buffer.from("x"),
  };
  const DATE = new Date(2024, 4, 6, 7, 8, 10).getTime();
  async function make(recipe: Recipe, name: string) {
    const tape = reel();
    let last: Outcome | undefined;
    for (const { args, paths } of passes(Object.keys(texts), recipe)) {
      last = await run({
        args: ["a", "-y", "-bd", ...args, "--", `/out/${name}`, "*"],
        give: paths.map((path) => ({ path, source: source(texts[path], DATE) })), onto: last?.made[0], from: last?.end, tape, engine,
      });
      expect(last.code, last.errors.join()).toBe(0);
    }
    return { made: last!.made, tape };
  }
  const base: Recipe = { format: "7z", level: "normal", password: "", hide: false, part: 0 };
  it.each<[Partial<Recipe>, string, number]>([
    [{}, "a.7z", 1],
    [{ level: "none" }, "a.7z", 1],
    [{ password: "contraseña", hide: true }, "a.7z", 1],
    [{ part: 12_000 }, "a.7z", 3],
    [{ format: "zip", level: "max" }, "a.zip", 1],
    [{ format: "zip", password: "clave" }, "a.zip", 1],
  ])("makes %o and opens it again", async (part, name, parts) => {
    const { made, tape } = await make({ ...base, ...part }, name);
    expect(made).toHaveLength(parts);
    const out = reel();
    const again = await run({
      args: ["x", "-y", `-p${part.password ?? ""}`, "-o/out", "--", made[0].path],
      give: made.map((file) => ({ path: file.path, source: source(content(file, tape)) })), tape: out, engine,
    });
    expect(again.code).toBe(0);
    expect(Object.fromEntries(again.made.map((file) => [file.path, content(file, out).equals(texts[file.path])]))).toEqual({ "Viaje/año.txt": true, "Viaje/foto.jpg": true, ".oculto": true });
    expect(Math.abs(again.made[0].date - DATE)).toBeLessThan(2001);
  });
  it("makes a plain ZIP without the engine", async () => {
    const blob = await zipBlobs(Object.entries(texts).map(([name, data]) => ({ name, blob: new Blob([new Uint8Array(data)]), date: DATE, press: name.endsWith("txt") })));
    expect(blob.size).toBeLessThan(31_000);
    const out = reel();
    const again = await run({ args: ["x", "-y", "-p", "-o/out", "--", "a.zip"], give: [{ path: "a.zip", source: source(new Uint8Array(await blob.arrayBuffer())) }], tape: out, engine });
    expect(again.code).toBe(0);
    for (const file of again.made) expect(content(file, out).equals(texts[file.path])).toBe(true);
    expect(again.made[0].date).toBe(DATE);
  });
});

describe("decisions", () => {
  it("writes over, after and between pieces", () => {
    const tape = reel();
    const pieces: Piece[] = [];
    let end = put(pieces, tape, 0, Uint8Array.of(1, 2, 3), 0);
    end = put(pieces, tape, end, Uint8Array.of(9, 9), 6);
    end = put(pieces, tape, end, Uint8Array.of(4, 5, 6, 7, 8), 2);
    expect(end).toBe(8);
    expect([...content({ path: "", size: 8, date: 0, pieces }, tape)]).toEqual([1, 2, 4, 5, 6, 7, 8, 9]);
  });
  it("puts parts together and nothing else", () => {
    const names = (list: string[]) => group(list.map((name) => ({ name }))).map(({ parts }) => parts.map(({ name }) => name));
    expect(names(["a.part2.rar", "b.zip", "a.part1.rar", "c.7z.002", "c.7z.001", "d.r00", "d.rar", "e.z01", "e.zip"])).toEqual([
      ["a.part1.rar", "a.part2.rar"], ["b.zip"], ["c.7z.001", "c.7z.002"], ["d.rar", "d.r00"], ["e.zip", "e.z01"],
    ]);
    expect(names(["a.zip", "a.zip", "a.7z"])).toEqual([["a.zip"], ["a.zip"], ["a.7z"]]);
  });
  it("names things", () => {
    expect(["x.part1.rar", "x.tar.gz", "x.zip.001", "mis.fotos.zip"].map(baseName)).toEqual(["x", "x", "x", "mis.fotos"]);
    expect(["a.tgz", "a.tar.gz", "notas.txt.gz"].map(inner)).toEqual(["a.tar", "a.tar", "notas.txt"]);
    expect(cleanPath("..\\a/./b//c")).toBe("a/b/c");
    expect(unique(["a.txt", "A.txt", "b/c", "b/c"])).toEqual(["a.txt", "A (2).txt", "b/c", "b/c (2)"]);
    expect(safeName(" Año: 2024?. ")).toBe("Año- 2024-");
    expect([wordFits("zip", "Abc 12#"), wordFits("zip", "ñ"), wordFits("7z", "ñ")]).toEqual([true, false, true]);
    expect(isArchive("a.RAR") && isArchive("a.7z.001") && !isArchive("a.pdf")).toBe(true);
  });
});
