import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const STATIC_IMPORT = /(?:^|[;}\n])\s*import\s*(?:[\w*{][^"';]*?from\s*)?["']\.\/([^"']+\.js)["']/g;

/**
 * Astro links each page's script but not the files that script imports, so the
 * browser finds them one step late. This lists them in the page's head.
 */
export default function modulePreload() {
  return {
    name: "holi-modulepreload",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const root = fileURLToPath(dir);
        const assets = path.join(root, "_astro");
        const known = new Map();
        const importsOf = async (file) => {
          if (!known.has(file)) {
            const code = await fs.readFile(path.join(assets, file), "utf8");
            known.set(file, [...code.matchAll(STATIC_IMPORT)].map((found) => found[1]));
          }
          return known.get(file);
        };
        const pages = (await fs.readdir(root, { recursive: true })).filter((file) => file.endsWith(".html"));
        for (const page of pages) {
          const file = path.join(root, page);
          const html = await fs.readFile(file, "utf8");
          const entries = [...html.matchAll(/<script type="module" src="\/_astro\/([^"]+)"/g)].map((found) => found[1]);
          const needed = new Set();
          const queue = [...entries];
          for (const next of queue) {
            for (const found of await importsOf(next)) {
              if (needed.has(found) || entries.includes(found)) continue;
              needed.add(found);
              queue.push(found);
            }
          }
          const links = [...needed].map((name) => `<link rel="modulepreload" href="/_astro/${name}">`).join("");
          if (links) await fs.writeFile(file, html.replace("</head>", `${links}</head>`));
        }
      },
    },
  };
}
