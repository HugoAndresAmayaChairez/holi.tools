import { type Scene, toSvg } from "./scene";

export type Format = "png" | "svg" | "pdf" | "jpg" | "webp";
export const FORMATS: Format[] = ["png", "svg", "pdf", "jpg", "webp"];
const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" } as const;

/** Paint a scene on a canvas `width` pixels wide. */
export async function paint(scene: Scene, width: number, background = ""): Promise<HTMLCanvasElement> {
  const image = new Image();
  const url = URL.createObjectURL(new Blob([toSvg(scene, "tinta", width)], { type: "image/svg+xml" }));
  try {
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.round((width * scene.height) / scene.width);
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("Canvas");
    if (background) {
      pen.fillStyle = background;
      pen.fillRect(0, 0, canvas.width, canvas.height);
    }
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      // Browsers fall back to PNG when they cannot write the asked type.
      (blob) => (blob && blob.type === type ? resolve(blob) : reject(new Error(`No ${type}`))),
      type,
      quality,
    ),
  );

export async function exportScene(scene: Scene, format: Format, pixels: number, title: string): Promise<Blob> {
  if (format === "svg") return new Blob([toSvg(scene)], { type: "image/svg+xml" });
  if (format === "pdf") {
    const { scenePdf } = await import("./pdf");
    return scenePdf(scene, scene.width === 210 ? (210 / 25.4) * 72 : 360, title);
  }
  // JPG has no transparency, so it gets white behind.
  return toBlob(await paint(scene, pixels, format === "jpg" ? "#ffffff" : ""), MIME[format], 0.94);
}
