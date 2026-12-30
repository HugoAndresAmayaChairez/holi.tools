import type { Pixels } from "./detect";

export type Look = "photo" | "color" | "gray" | "ink";
export const LOOKS: Look[] = ["color", "gray", "ink", "photo"];

type Plane = Float32Array;

/** One pass of a box average in each direction, `reach` pixels to each side. */
function average(from: Plane, width: number, height: number, reach: number): Plane {
  const side = new Float32Array(from.length);
  const span = reach * 2 + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = from[row] * (reach + 1);
    for (let x = 1; x <= reach; x++) sum += from[row + Math.min(width - 1, x)];
    for (let x = 0; x < width; x++) {
      side[row + x] = sum / span;
      sum += from[row + Math.min(width - 1, x + reach + 1)] - from[row + Math.max(0, x - reach)];
    }
  }
  const out = new Float32Array(from.length);
  for (let x = 0; x < width; x++) {
    let sum = side[x] * (reach + 1);
    for (let y = 1; y <= reach; y++) sum += side[Math.min(height - 1, y) * width + x];
    for (let y = 0; y < height; y++) {
      out[y * width + x] = sum / span;
      sum += side[Math.min(height - 1, y + reach + 1) * width + x] - side[Math.max(0, y - reach) * width + x];
    }
  }
  return out;
}
function extreme(from: Plane, width: number, height: number, reach: number, pick: (a: number, b: number) => number): Plane {
  const side = new Float32Array(from.length);
  const out = new Float32Array(from.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let best = from[y * width + x];
      for (let near = Math.max(0, x - reach); near <= Math.min(width - 1, x + reach); near++) best = pick(best, from[y * width + near]);
      side[y * width + x] = best;
    }
  for (let x = 0; x < width; x++)
    for (let y = 0; y < height; y++) {
      let best = side[y * width + x];
      for (let near = Math.max(0, y - reach); near <= Math.min(height - 1, y + reach); near++) best = pick(best, side[near * width + x]);
      out[y * width + x] = best;
    }
  return out;
}

/** The light that falls on the paper, as if nothing were written on it, on a coarse grid. */
interface Light {
  planes: [Plane, Plane, Plane];
  width: number;
  height: number;
  cell: number;
}
export function lightOf({ data, width, height }: Pixels): Light {
  const cell = Math.max(4, Math.round(Math.max(width, height) / 220));
  const w = Math.ceil(width / cell);
  const h = Math.ceil(height / cell);
  const planes = [0, 1, 2].map((channel) => {
    const small = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // The bright end of each cell is paper, unless the cell is all ink. The second brightest avoids a stray glint.
        let first = 0;
        let second = 0;
        const step = Math.max(1, cell >> 2);
        for (let py = y * cell; py < Math.min(height, (y + 1) * cell); py += step)
          for (let px = x * cell; px < Math.min(width, (x + 1) * cell); px += step) {
            const value = data[(py * width + px) * 4 + channel];
            if (value > first) {
              second = first;
              first = value;
            } else if (value > second) second = value;
          }
        small[y * w + x] = second || first;
      }
    // Closing fills letters and lines with the paper around them; shadows, being wider, stay.
    const reach = 5;
    const closed = extreme(extreme(small, w, h, reach, Math.max), w, h, reach, Math.min);
    const soft = average(average(closed, w, h, 2), w, h, 2);
    // A large dark picture is not a shadow: do not bleach it.
    const sorted = Float32Array.from(soft).sort();
    const least = sorted[Math.floor(sorted.length * 0.9)] * 0.32;
    return soft.map((value) => Math.max(value, least, 1));
  }) as [Plane, Plane, Plane];
  return { planes, width: w, height: h, cell };
}

/** Divide by the light, so that paper becomes white wherever it was photographed. */
function flatten(page: Pixels): Uint8ClampedArray {
  const { data, width, height } = page;
  const light = lightOf(page);
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) {
    const gy = Math.max(0, Math.min(light.height - 1.001, (y + 0.5) / light.cell - 0.5));
    const top = gy | 0;
    const fy = gy - top;
    const low = Math.min(light.height - 1, top + 1) * light.width;
    for (let x = 0; x < width; x++) {
      const gx = Math.max(0, Math.min(light.width - 1.001, (x + 0.5) / light.cell - 0.5));
      const left = gx | 0;
      const fx = gx - left;
      const right = Math.min(light.width - 1, left + 1);
      const at = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const plane = light.planes[channel];
        const up = plane[top * light.width + left] * (1 - fx) + plane[top * light.width + right] * fx;
        const down = plane[low + left] * (1 - fx) + plane[low + right] * fx;
        out[at + channel] = (data[at + channel] * 255) / (up * (1 - fy) + down * fy);
      }
      out[at + 3] = 255;
    }
  }
  return out;
}

/** Erase slivers of table along the sides: dark runs that start at the very edge and soon reach paper. */
function trim(data: Uint8ClampedArray, width: number, height: number): void {
  const sweep = (count: number, long: number, at: (line: number, step: number) => number) => {
    const most = Math.round(long * 0.022);
    for (let line = 0; line < count; line++) {
      let end = 0;
      while (end <= most) {
        const place = at(line, end) * 4;
        if (Math.min(data[place], data[place + 1], data[place + 2]) > 236) break;
        end++;
      }
      // Longer than that is part of the page, such as a picture printed to the edge.
      if (end <= most) for (let step = 0; step < end; step++) data.fill(255, at(line, step) * 4, at(line, step) * 4 + 4);
    }
  };
  sweep(height, width, (y, x) => y * width + x);
  sweep(height, width, (y, x) => y * width + width - 1 - x);
  sweep(width, height, (x, y) => y * width + x);
  sweep(width, height, (x, y) => (height - 1 - y) * width + x);
}

/** Below `black` is full ink, above `white` is clean paper. */
function curve(black: number, white: number, bend: number): Uint8ClampedArray {
  return Uint8ClampedArray.from({ length: 256 }, (_, value) => 255 * Math.max(0, Math.min(1, (value - black) / (white - black))) ** bend);
}

/**
 * Give the page its look. `force` goes from 0 to 100, with 50 as the usual:
 * more makes faint writing darker, less leaves the paper cleaner.
 */
export function clean(page: Pixels, look: Look, force: number): Pixels {
  if (look === "photo") return page;
  const { width, height } = page;
  const flat = flatten(page);
  const push = (force - 50) / 50;
  if (look === "color") {
    const map = curve(40 + push * 28, 226 + push * 18, 1.15 + push * 0.45);
    for (let at = 0; at < flat.length; at += 4) {
      const red = flat[at];
      const green = flat[at + 1];
      const blue = flat[at + 2];
      // Scale the three channels together: the ink keeps its hue instead of turning grey.
      const top = Math.max(red, green, blue, 1);
      const middle = (red * 77 + green * 150 + blue * 29) >> 8;
      const wanted = map[middle] / Math.max(1, middle);
      const vivid = 1.18;
      const lift = Math.min(wanted, 255 / top);
      flat[at] = middle * wanted + (red - middle) * lift * vivid;
      flat[at + 1] = middle * wanted + (green - middle) * lift * vivid;
      flat[at + 2] = middle * wanted + (blue - middle) * lift * vivid;
    }
    trim(flat, width, height);
    return { data: flat, width, height };
  }
  const gray = new Float32Array(width * height);
  for (let at = 0; at < gray.length; at++) gray[at] = (flat[at * 4] * 77 + flat[at * 4 + 1] * 150 + flat[at * 4 + 2] * 29) / 256;
  if (look === "gray") {
    const map = curve(48 + push * 28, 226 + push * 18, 1.15 + push * 0.45);
    for (let at = 0; at < gray.length; at++) flat[at * 4] = flat[at * 4 + 1] = flat[at * 4 + 2] = map[Math.round(Math.min(255, gray[at]))];
    trim(flat, width, height);
    return { data: flat, width, height };
  }
  // Pure black and white: each pixel against the paper around it.
  const around = average(gray, width, height, Math.max(6, Math.round(Math.max(width, height) / 90)));
  const gap = 0.17 - push * 0.11;
  for (let at = 0; at < gray.length; at++) {
    const value = gray[at] < 88 || (gray[at] < around[at] * (1 - gap) && gray[at] < 222 + push * 20) ? 0 : 255;
    flat[at * 4] = flat[at * 4 + 1] = flat[at * 4 + 2] = value;
  }
  trim(flat, width, height);
  return { data: flat, width, height };
}

/** One bit per pixel, rows padded to whole bytes, white as 1: what a PDF expects. */
export function pack({ data, width, height }: Pixels): Uint8Array {
  const row = Math.ceil(width / 8);
  const out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if (data[(y * width + x) * 4] > 127) out[y * row + (x >> 3)] |= 128 >> (x & 7);
  return out;
}
