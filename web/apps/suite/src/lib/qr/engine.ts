import init, { ball_sample, body_sample, frame_sample, qr_paths, text_path } from "@holi/wasm-qr-paths";
import { hasLogo, levelOf, type Design } from "./design";
import { codeScene, posterScene, wrap, type Outline, type Paths, type Scene } from "./scene";

let font: Uint8Array | null = null;
let ready: Promise<void> | null = null;

/** Load the QR engine and the label font once. */
export function loadEngine(fontUrl: string): Promise<void> {
  ready ??= Promise.all([
    init(),
    fetch(fontUrl).then(async (reply) => {
      if (!reply.ok) throw new Error(`Font: ${reply.status}`);
      font = new Uint8Array(await reply.arrayBuffer());
    }),
  ]).then(
    () => undefined,
    (error) => {
      ready = null;
      throw error;
    },
  );
  return ready;
}

/** Paths of a code, or null when the text is empty or does not fit. */
export function makePaths(text: string, design: Design): Paths | null {
  if (!text) return null;
  try {
    const made = qr_paths(
      text,
      levelOf(design),
      design.body,
      design.frame,
      design.ball,
      hasLogo(design) ? design.logoSize / 100 : 0,
    );
    const paths = { size: made.size, clear: made.clear, body: made.body, frame: made.frame, ball: made.ball };
    made.free();
    return paths;
  } catch {
    return null;
  }
}

export function outline(text: string): Outline & { missing: string } {
  if (!font || !text) return { width: 0, d: "", missing: "" };
  const made = text_path(font, text, -0.04);
  const line = { width: made.width, d: made.d, missing: made.missing };
  made.free();
  return line;
}

export const samples = { body: body_sample, frame: frame_sample, ball: ball_sample };

export function sceneOf(text: string, design: Design): Scene {
  const label = design.label === "bottom" || design.label === "top" ? outline(design.labelText.trim()) : null;
  return codeScene(makePaths(text, design), design, label);
}

export function signOf(text: string, design: Design, title: string): Scene {
  const lines = wrap(title, 5.6, (part) => outline(part).width).slice(0, 4);
  return posterScene(makePaths(text, design), design, lines.map(outline));
}
