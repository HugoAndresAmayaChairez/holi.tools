declare module "gifenc" {
  type Color = number[];
  type Pixels = "rgb565" | "rgb444" | "rgba4444";
  export function quantize(data: Uint8Array | Uint8ClampedArray, colors: number, options?: { format?: Pixels }): Color[];
  export function applyPalette(data: Uint8Array | Uint8ClampedArray, palette: Color[], format?: Pixels): Uint8Array;
  export function GIFEncoder(): {
    writeFrame(index: Uint8Array, width: number, height: number, options: {
      palette?: Color[]; delay?: number; transparent?: boolean; transparentIndex?: number; dispose?: number; repeat?: number;
    }): void;
    finish(): void;
    bytes(): Uint8Array;
  };
}
