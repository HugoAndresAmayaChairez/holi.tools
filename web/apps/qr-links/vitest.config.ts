import { defineConfig } from "vitest/config";
// One real server for the whole file: it takes a few seconds to start.
export default defineConfig({ test: { hookTimeout: 60_000, testTimeout: 20_000 } });
