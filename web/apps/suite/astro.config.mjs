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
    server: { fs: { allow: [repoRoot] } },
    worker: { format: "es" },
    optimizeDeps: { exclude: ["@jsquash/avif", "@jsquash/jpeg", "@jsquash/webp", "@holi/wasm-png", "@holi/wasm-qr-paths", "@holi/wasm-qr-reader", "@holi/wasm-vision"] },
    optimizeDeps: { exclude: ["@jsquash/avif", "@jsquash/jpeg", "@jsquash/webp", "@holi/wasm-png", "@holi/wasm-qr-paths", "@holi/wasm-qr-reader", "@holi/wasm-room"] },
  },
});
