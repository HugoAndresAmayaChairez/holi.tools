import type { Stroke } from "./plan";

/** How much of each pixel belongs to the subject, from 0 to 255, at the size the model works in. */
export interface Mask {
  width: number;
  height: number;
  alpha: Uint8Array;
}
interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Drop loose specks: islands far smaller than the largest one are the background, not the subject. */
export function tidy(mask: Mask): Mask {
  const { width, height } = mask;
  const island = new Int32Array(width * height);
  const sizes = [0];
  const line: number[] = [];
  for (let start = 0; start < island.length; start++) {
    if (island[start] || mask.alpha[start] < 20) continue;
    const name = sizes.push(0) - 1;
    island[start] = name;
    line.push(start);
    while (line.length) {
      const at = line.pop()!;
      sizes[name]++;
      const x = at % width;
      for (const next of [x > 0 ? at - 1 : -1, x < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (next < 0 || next >= island.length || island[next] || mask.alpha[next] < 20) continue;
        island[next] = name;
        line.push(next);
      }
    }
  }
  const least = sizes.reduce((most, size) => Math.max(most, size), 0) * 0.01;
  return { width, height, alpha: mask.alpha.map((value, at) => (island[at] && sizes[island[at]] < least ? 0 : value)) };
}

/** The mask with the person's own corrections painted over it. */
export function painted(mask: Mask, strokes: Stroke[]): Mask {
  if (!strokes.length) return mask;
  const { width, height } = mask;
  const alpha = mask.alpha.slice();
  for (const { keep, size, points } of strokes) {
    const radius = Math.max(1, size * Math.max(width, height));
    const dab = (cx: number, cy: number) => {
      for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(height - 1, cy + radius); y++) {
        for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(width - 1, cx + radius); x++) {
          const part = Math.min(1, Math.max(0, radius + 0.5 - Math.hypot(x - cx, y - cy)));
          const at = y * width + x;
          alpha[at] += ((keep ? 255 : 0) - alpha[at]) * part;
        }
      }
    };
    for (let at = 0; at < points.length; at += 2) {
      const x = points[at] * width - 0.5;
      const y = points[at + 1] * height - 0.5;
      const fromX = at ? points[at - 2] * width - 0.5 : x;
      const fromY = at ? points[at - 1] * height - 0.5 : y;
      const steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY) / (radius / 3)));
      for (let step = 1; step <= steps; step++) dab(fromX + ((x - fromX) * step) / steps, fromY + ((y - fromY) * step) / steps);
    }
  }
  return { width, height, alpha };
}

/** Mean of a square around every value, in linear time. */
function mean(from: Float32Array, width: number, height: number, radius: number): Float32Array {
  const half = new Float32Array(from.length);
  const out = new Float32Array(from.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let sum = 0;
    for (let x = 0; x < Math.min(radius, width); x++) sum += from[row + x];
    for (let x = 0; x < width; x++) {
      if (x + radius < width) sum += from[row + x + radius];
      if (x - radius - 1 >= 0) sum -= from[row + x - radius - 1];
      half[row + x] = sum / (Math.min(width - 1, x + radius) - Math.max(0, x - radius) + 1);
    }
  }
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = 0; y < Math.min(radius, height); y++) sum += half[y * width + x];
    for (let y = 0; y < height; y++) {
      if (y + radius < height) sum += half[(y + radius) * width + x];
      if (y - radius - 1 >= 0) sum -= half[(y - radius - 1) * width + x];
      out[y * width + x] = sum / (Math.min(height - 1, y + radius) - Math.max(0, y - radius) + 1);
    }
  }
  return out;
}

/**
 * Cut the subject out of `photo`, in place. `small` is the same photo at the size of the mask.
 * A guided filter carries the mask to full size along the real edges, and the old background's
 * colour is taken out of hair and soft borders so no halo is left on the new one.
 */
export function cutOut(photo: Pixels, small: Pixels, mask: Mask): void {
  const { width, height } = mask;
  const total = width * height;
  const share = Float32Array.from(mask.alpha, (value) => value / 255);
  const plane = () => new Float32Array(total);
  const light = plane();
  const pixels = small.data;
  for (let at = 0; at < total; at++) light[at] = (pixels[at * 4] * 0.299 + pixels[at * 4 + 1] * 0.587 + pixels[at * 4 + 2] * 0.114) / 255;

  const near = 2;
  const times = (a: Float32Array, b: Float32Array) => a.map((value, at) => value * b[at]);
  const meanLight = mean(light, width, height, near);
  const meanShare = mean(share, width, height, near);
  const both = mean(times(light, share), width, height, near);
  const square = mean(times(light, light), width, height, near);
  const slope = plane();
  const base = plane();
  for (let at = 0; at < total; at++) {
    slope[at] = (both[at] - meanLight[at] * meanShare[at]) / (square[at] - meanLight[at] ** 2 + 4e-4);
    base[at] = meanShare[at] - slope[at] * meanLight[at];
  }
  const slopes = mean(slope, width, height, near);
  const bases = mean(base, width, height, near);

  // Colour of the subject and of the background around every point.
  const wide = Math.max(4, Math.round(Math.max(width, height) / 90));
  const inside = mean(share, width, height, wide);
  const outside = inside.map((value) => 1 - value);
  const front: Float32Array[] = [];
  const back: Float32Array[] = [];
  for (let channel = 0; channel < 3; channel++) {
    const kept = plane();
    const left = plane();
    for (let at = 0; at < total; at++) {
      kept[at] = pixels[at * 4 + channel] * share[at];
      left[at] = pixels[at * 4 + channel] * (1 - share[at]);
    }
    front.push(mean(kept, width, height, wide).map((value, at) => value / Math.max(1e-3, inside[at])));
    back.push(mean(left, width, height, wide).map((value, at) => value / Math.max(1e-3, outside[at])));
  }

  const { data } = photo;
  for (let y = 0; y < photo.height; y++) {
    const v = Math.min(height - 1, Math.max(0, ((y + 0.5) * height) / photo.height - 0.5));
    const top = Math.min(height - 1, Math.floor(v)) * width;
    const low = Math.min(height - 1, Math.floor(v) + 1) * width;
    const down = v - Math.floor(v);
    for (let x = 0; x < photo.width; x++) {
      const u = Math.min(width - 1, Math.max(0, ((x + 0.5) * width) / photo.width - 0.5));
      const left = Math.floor(u);
      const right = Math.min(width - 1, left + 1);
      const over = u - left;
      const a = (1 - over) * (1 - down);
      const b = over * (1 - down);
      const c = (1 - over) * down;
      const d = over * down;
      const pick = (from: Float32Array) => from[top + left] * a + from[top + right] * b + from[low + left] * c + from[low + right] * d;
      const at = (y * photo.width + x) * 4;
      const shine = (data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114) / 255;
      // The ends are pushed out a little so solid parts stay solid.
      const alpha = Math.min(1, Math.max(0, (pick(slopes) * shine + pick(bases) - 0.04) / 0.92));
      if (alpha > 0 && alpha < 1) {
        for (let channel = 0; channel < 3; channel++) {
          const subject = pick(front[channel]);
          const old = pick(back[channel]);
          data[at + channel] = subject + alpha * (data[at + channel] - alpha * subject - (1 - alpha) * old);
        }
      }
      data[at + 3] = Math.round(data[at + 3] * alpha);
    }
  }
}
