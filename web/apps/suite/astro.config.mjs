import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import modulePreload from "./modulepreload.mjs";
import voiceModels from "./voicemodels.mjs";
import relayHeaders from "./relay-headers.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export default defineConfig({
  site: "https://holi.tools",
  integrations: [modulePreload(), voiceModels(), relayHeaders()],
  devToolbar: { enabled: false },
  vite: {
    // Speech runs on the processor. The build for graphics cards is twice the size and over the limit of Cloudflare Pages.
    resolve: { alias: { "onnxruntime-web/webgpu": "onnxruntime-web/wasm" } },
    // Hundreds of small PDF parts: each one is a file, so only the ones a page needs are downloaded.
    build: { assetsInlineLimit: (file) => (file.includes("pdfjs-dist") ? false : undefined) },
    server: { fs: { allow: [repoRoot] } },
    worker: { format: "es" },
    optimizeDeps: { exclude: ["@holi/wasm-docs", "@holi/wasm-pdf", "@holi/wasm-png", "@holi/wasm-qr-paths", "@holi/wasm-qr-reader", "@holi/wasm-room", "@holi/wasm-stems", "@holi/wasm-vision", "@jsquash/avif", "@jsquash/jpeg", "@jsquash/webp"] },
  },
});
