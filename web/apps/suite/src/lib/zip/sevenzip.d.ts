declare module "sevenzip-wasm" {
  // Emscripten's own file system, which has no published types for custom files.
  export default function SevenZip(options?: Record<string, unknown>): Promise<any>;
}
