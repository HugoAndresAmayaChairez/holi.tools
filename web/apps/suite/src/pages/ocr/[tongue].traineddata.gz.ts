import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { APIRoute } from "astro";
import { LANGS } from "../../lib/i18n/langs";

/** The languages Holi Scan reads, copied from their packages at build time. The reader asks for these exact names. */
export const getStaticPaths = () => LANGS.map(({ reader: tongue }) => ({ params: { tongue } }));

export const GET: APIRoute = async ({ params }) => {
  const from = createRequire(`${process.cwd()}/package.json`);
  const bytes = await readFile(from.resolve(`@tesseract.js-data/${params.tongue}/4.0.0_best_int/${params.tongue}.traineddata.gz`));
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/gzip" } });
};
