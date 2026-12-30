import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import modulePreload from "./modulepreload.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export default defineConfig({
  site: "https://holi.tools",
  integrations: [modulePreload()],
  devToolbar: { enabled: false },
  vite: {
    // Hundreds of small PDF parts: each one is a file, so only the ones a page needs are downloaded.
    build: { assetsInlineLimit: (file) => (file.includes("pdfjs-dist") ? false : undefined) },
    server: { fs: { allow: [repoRoot] } },
    worker: { format: "es" },
    optimizeDeps: { exclude: ["@jsquash/avif", "@jsquash/jpeg", "@jsquash/webp", "@holi/wasm-png", "@holi/wasm-qr-paths", "@holi/wasm-qr-reader", "@holi/wasm-vision"] },
    optimizeDeps: { exclude: ["@jsquash/avif", "@jsquash/jpeg", "@jsquash/webp", "@holi/wasm-png", "@holi/wasm-qr-paths", "@holi/wasm-qr-reader", "@holi/wasm-room"] },
    optimizeDeps: { exclude: ["@jsquash/avif", "@jsquash/jpeg", "@jsquash/webp", "@holi/wasm-pdf", "@holi/wasm-png", "@holi/wasm-qr-paths", "@holi/wasm-qr-reader"] },
  },
});
