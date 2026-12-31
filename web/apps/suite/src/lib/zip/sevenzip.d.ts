declare module "sevenzip-wasm" {
  // Emscripten's own file system, which has no published types for custom files.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export default function SevenZip(options?: Record<string, unknown>): Promise<any>;
}
