import { isHeic } from "./heic";

/** Open any photo as upright pixels. Only Safari reads HEIC, so other browsers get a decoder when one shows up. */
export async function openPhoto(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (error) {
    if (!(await isHeic(file))) throw error;
    return decodeHeic(new Uint8Array(await file.arrayBuffer()));
  }
}

/** iPhones save in Display P3; read as sRGB their colours would look washed out. */
export function isP3(bytes: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 40_000)).replace(/\0/g, "");
  return head.includes("Display P3");
}

/** The part of libheif used here. */
interface Heif {
  HeifDecoder: new () => { decode(bytes: Uint8Array): HeifPhoto[] };
}
interface HeifPhoto {
  is_primary(): boolean;
  get_width(): number;
  get_height(): number;
  display(pixels: ImageData, done: (pixels: ImageData | null) => void): void;
  free(): void;
}
let ready: Promise<Heif> | null = null;
async function load(): Promise<Heif> {
  const [{ default: start }, { default: url }] = await Promise.all([
    import("libheif-js/libheif-wasm/libheif.js"),
    import("libheif-js/libheif-wasm/libheif.wasm?url"),
  ]);
  const answer = await fetch(url);
  if (!answer.ok) throw new Error("HEIC decoder");
  return start({ wasmBinary: await answer.arrayBuffer() }) as unknown as Heif;
}

async function decodeHeic(bytes: Uint8Array): Promise<ImageBitmap> {
  ready ??= load().catch((error) => {
    ready = null;
    throw error;
  });
  const lib = await ready;
  const found = new lib.HeifDecoder().decode(bytes);
  try {
    const photo = found.find((item) => item.is_primary()) ?? found[0];
    if (!photo) throw new Error("Empty HEIC");
    const width = photo.get_width();
    const height = photo.get_height();
    const pixels = new ImageData(width, height, { colorSpace: isP3(bytes) ? "display-p3" : "srgb" });
    await new Promise<void>((resolve, reject) =>
      photo.display(pixels, (done) => (done ? resolve() : reject(new Error("Broken HEIC")))),
    );
    return await createImageBitmap(pixels);
  } finally {
    found.forEach((item) => item.free());
  }
}
