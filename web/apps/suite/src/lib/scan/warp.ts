import type { Pixels } from "./detect";
import { squareTo, type Quad, type Size } from "./geometry";

/** Straighten the page inside `quad`. Several samples per pixel when it shrinks, so small print stays smooth. */
export function warp(photo: Pixels, quad: Quad, size: Size): Pixels {
  const { data, width, height } = photo;
  const corners = quad.map(({ x, y }) => ({ x: x * width, y: y * height }));
  const [a, b, c, d, e, f, g, h] = squareTo(corners);
  const out = new Uint8ClampedArray(size.width * size.height * 4);
  const across = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y) / size.width;
  const down = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y) / size.height;
  const grid = Math.max(1, Math.min(4, Math.round(Math.max(across, down))));
  const share = 1 / (grid * grid);
  let to = 0;
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let row = 0; row < grid; row++)
        for (let column = 0; column < grid; column++) {
          const u = (x + (column + 0.5) / grid) / size.width;
          const v = (y + (row + 0.5) / grid) / size.height;
          const w = 1 / (g * u + h * v + 1);
          const px = Math.max(0, Math.min(width - 1.001, (a * u + b * v + c) * w - 0.5));
          const py = Math.max(0, Math.min(height - 1.001, (d * u + e * v + f) * w - 0.5));
          const left = px | 0;
          const top = py | 0;
          const fx = px - left;
          const fy = py - top;
          const at = (top * width + left) * 4;
          const below = at + width * 4;
          const one = (1 - fx) * (1 - fy);
          const two = fx * (1 - fy);
          const three = (1 - fx) * fy;
          const four = fx * fy;
          red += data[at] * one + data[at + 4] * two + data[below] * three + data[below + 4] * four;
          green += data[at + 1] * one + data[at + 5] * two + data[below + 1] * three + data[below + 5] * four;
          blue += data[at + 2] * one + data[at + 6] * two + data[below + 2] * three + data[below + 6] * four;
        }
      out[to] = red * share;
      out[to + 1] = green * share;
      out[to + 2] = blue * share;
      out[to + 3] = 255;
      to += 4;
    }
  return { data: out, ...size };
}
