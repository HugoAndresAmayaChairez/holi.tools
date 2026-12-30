// Hosted pages use Holi's typefaces from their own address, never from another site.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/_f");
mkdirSync(out, { recursive: true });
for (const name of ["onest", "unbounded"]) {
  for (const set of ["latin", "latin-ext"]) {
    copyFileSync(require.resolve(`@fontsource-variable/${name}/files/${name}-${set}-wght-normal.woff2`), path.join(out, `${name}-${set}.woff2`));
  }
}
