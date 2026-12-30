import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import modulePreload from "./modulepreload.mjs";
import relayHeaders from "./relay-headers.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export default defineConfig({
  site: "https://holi.tools",
  integrations: [modulePreload(), relayHeaders()],
  devToolbar: { enabled: false },
  vite: {
    // Hundreds of small PDF parts: each one is a file, so only the ones a page needs are downloaded.
    build: { assetsInlineLimit: (file) => (file.includes("pdfjs-dist") ? false : undefined) },
    server: { fs: { allow: [repoRoot] } },
    worker: { format: "es" },
    optimizeDeps: { exclude: ["@holi/wasm-pdf", "@holi/wasm-png", "@holi/wasm-qr-paths", "@holi/wasm-qr-reader", "@holi/wasm-room", "@holi/wasm-stems", "@holi/wasm-vision", "@jsquash/avif", "@jsquash/jpeg", "@jsquash/webp"] },
  },
});
