import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { zipBlobs } from "./zip";

it("packs files that come out the same, accents included", async () => {
  const song = Uint8Array.from({ length: 100_003 }, (_, at) => (at * 31) % 251);
  const zip = await zipBlobs([{ name: "canción (música).mp3", blob: new Blob([song]) }, { name: "vacío.txt", blob: new Blob([]) }]);
  const out = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(out)).toEqual(["canción (música).mp3", "vacío.txt"]);
  expect(out["canción (música).mp3"]).toEqual(song);
});
it("stops when asked", async () => {
  await expect(zipBlobs([{ name: "a", blob: new Blob(["a"]) }], AbortSignal.abort())).rejects.toThrow();
});
