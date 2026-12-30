/** Character maps, fonts and decoders that some PDFs need. Each one downloads only when a page asks for it. */
const urls: Record<string, string> = {
  ...(import.meta.glob("../../../node_modules/pdfjs-dist/cmaps/*.bcmap", { query: "?url", import: "default", eager: true }) as Record<string, string>),
  ...(import.meta.glob("../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}", { query: "?url", import: "default", eager: true }) as Record<string, string>),
  ...(import.meta.glob("../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm", { query: "?url", import: "default", eager: true }) as Record<string, string>),
};
const byName = new Map(Object.entries(urls).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1), url]));

export class Parts {
  async fetch({ filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = byName.get(filename);
    const answer = url && (await fetch(url));
    if (!answer || !answer.ok) throw new Error(`Missing ${filename}`);
    return new Uint8Array(await answer.arrayBuffer());
  }
}
