import { area, convex, type Point, type Quad, type Size } from "./geometry";

/** Pixels as a canvas gives them. */
export interface Pixels extends Size {
  data: Uint8ClampedArray;
}
export interface Found {
  quad: Quad;
  /** From 0 to 1: how much of the outline is a real edge. */
  sure: number;
}

/** The detector works on a small copy; this is its long side. */
export const SMALL = 360;
const ANGLES = 180;
const COS = Float32Array.from({ length: ANGLES }, (_, at) => Math.cos((at * Math.PI) / ANGLES));
const SIN = Float32Array.from({ length: ANGLES }, (_, at) => Math.sin((at * Math.PI) / ANGLES));

/** A soft blur, twice, so that paper grain and small print do not look like edges. */
function blur(from: Float32Array, width: number, height: number): Float32Array {
  let now = from;
  for (let pass = 0; pass < 2; pass++) {
    const side = new Float32Array(now.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = y * width + x;
        side[at] = (now[at - (x > 0 ? 1 : 0)] + 2 * now[at] + now[at + (x < width - 1 ? 1 : 0)]) / 4;
      }
    const down = new Float32Array(now.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = y * width + x;
        down[at] = (side[at - (y > 0 ? width : 0)] + 2 * side[at] + side[at + (y < height - 1 ? width : 0)]) / 4;
      }
    now = down;
  }
  return now;
}

interface Edges extends Size {
  /** The strongest change of any colour channel, scaled to the photo's own contrast. */
  gx: Float32Array;
  gy: Float32Array;
  force: Float32Array;
  data: Uint8ClampedArray;
}
function edgesOf({ data, width, height }: Pixels): Edges {
  const size = width * height;
  const gx = new Float32Array(size);
  const gy = new Float32Array(size);
  const force = new Float32Array(size);
  for (let channel = 0; channel < 3; channel++) {
    const raw = new Float32Array(size);
    for (let at = 0; at < size; at++) raw[at] = data[at * 4 + channel];
    const soft = blur(raw, width, height);
    for (let y = 1; y < height - 1; y++)
      for (let x = 1; x < width - 1; x++) {
        const at = y * width + x;
        const h = soft[at + 1 - width] - soft[at - 1 - width] + 2 * (soft[at + 1] - soft[at - 1]) + soft[at + 1 + width] - soft[at - 1 + width];
        const v = soft[at + width - 1] - soft[at - width - 1] + 2 * (soft[at + width] - soft[at - width]) + soft[at + width + 1] - soft[at - width + 1];
        const now = Math.hypot(h, v);
        if (now > force[at]) {
          force[at] = now;
          gx[at] = h;
          gy[at] = v;
        }
      }
  }
  // A weak edge of white paper on a white table matters as much as a strong one: compare with the typical edge.
  const some = [];
  for (let at = 0; at < size; at += 7) some.push(force[at]);
  some.sort((a, b) => a - b);
  // Dense print must not set the bar so high that the outline falls below it.
  const typical = Math.min(110, Math.max(10, some[Math.floor(some.length * 0.88)]));
  for (let at = 0; at < size; at++) force[at] = Math.min(1, force[at] / typical);
  return { width, height, gx, gy, force, data };
}

interface Line {
  /** The line is every point where x·nx + y·ny = far. */
  nx: number;
  ny: number;
  far: number;
  angle: number;
  votes: number;
  /** The border of the photo, for sheets that run out of it. */
  border: boolean;
}

function linesOf({ width, height, gx, gy, force }: Edges, most: number): Line[] {
  const reach = Math.ceil(Math.hypot(width, height));
  const wide = reach * 2 + 1;
  const votes = new Float32Array(ANGLES * wide);
  for (let y = 2; y < height - 2; y++)
    for (let x = 2; x < width - 2; x++) {
      const at = y * width + x;
      const now = force[at];
      if (now < 0.3) continue;
      // Only the crest of each edge votes.
      const h = gx[at];
      const v = gy[at];
      const step = Math.abs(h) > Math.abs(v) ? 1 : width;
      if (force[at - step] > now || force[at + step] > now) continue;
      const angle = Math.round((Math.atan2(v, h) * ANGLES) / Math.PI);
      for (let off = -4; off <= 4; off++) {
        const turn = (angle + off + ANGLES * 2) % ANGLES;
        votes[turn * wide + Math.round(x * COS[turn] + y * SIN[turn]) + reach] += now;
      }
    }
  const soft = new Float32Array(votes.length);
  for (let turn = 0; turn < ANGLES; turn++)
    for (let at = turn * wide + 1; at < (turn + 1) * wide - 1; at++) soft[at] = votes[at - 1] * 0.6 + votes[at] + votes[at + 1] * 0.6;

  const lines: Line[] = [];
  const least = Math.min(width, height) * 0.12;
  while (lines.length < most) {
    let best = 0;
    for (let at = 1; at < soft.length; at++) if (soft[at] > soft[best]) best = at;
    if (soft[best] < least) break;
    const turn = Math.floor(best / wide);
    const far = (best % wide) - reach;
    lines.push({ nx: COS[turn], ny: SIN[turn], far, angle: turn, votes: soft[best], border: false });
    for (let off = -6; off <= 6; off++) {
      const near = turn + off;
      const flipped = near < 0 || near >= ANGLES;
      const middle = (flipped ? -far : far) + reach;
      const row = ((near + ANGLES) % ANGLES) * wide;
      soft.fill(0, row + Math.max(0, middle - 5), row + Math.min(wide, middle + 6));
    }
  }
  return lines;
}

const cross = (a: Line, b: Line): Point | null => {
  const base = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(base) < 0.2) return null;
  return { x: (a.far * b.ny - b.far * a.ny) / base, y: (a.nx * b.far - b.nx * a.far) / base };
};
const apart = (a: number, b: number) => {
  const off = Math.abs(a - b) % ANGLES;
  return Math.min(off, ANGLES - off);
};

const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

/** How much of the side from `a` to `b` is an edge that crosses it, and whether the paper is the lighter part. */
function support(edges: Edges, a: Point, b: Point): { real: number; light: number } {
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  // With corners in clockwise order, this points into the page.
  const nx = -(b.y - a.y) / long;
  const ny = (b.x - a.x) / long;
  const steps = Math.max(12, Math.round(long / 3));
  let real = 0;
  let light = 0;
  const within: number[][] = [[], [], []];
  const beyond: number[][] = [[], [], []];
  for (let step = 0; step < steps; step++) {
    const part = 0.03 + (0.94 * step) / (steps - 1);
    const x = a.x + (b.x - a.x) * part;
    const y = a.y + (b.y - a.y) * part;
    let best = 0;
    let way = 0;
    for (let off = -2; off <= 2; off++) {
      const px = Math.round(x + nx * off);
      const py = Math.round(y + ny * off);
      if (px < 0 || py < 0 || px >= edges.width || py >= edges.height) continue;
      const at = py * edges.width + px;
      const size = Math.hypot(edges.gx[at], edges.gy[at]) || 1;
      const along = (edges.gx[at] * nx + edges.gy[at] * ny) / size;
      const worth = Math.abs(along) > 0.8 ? edges.force[at] : 0;
      if (worth > best) {
        best = worth;
        way = Math.sign(along);
      }
    }
    // Being an edge counts more than being a strong one.
    real += Math.min(1, best * 1.6);
    light += best * way;
    const inside = Math.round(y + ny * 6) * edges.width + Math.round(x + nx * 6);
    const outX = Math.round(x - nx * 6);
    const outY = Math.round(y - ny * 6);
    if (outX < 0 || outY < 0 || outX >= edges.width || outY >= edges.height) continue;
    const outside = outY * edges.width + outX;
    for (let channel = 0; channel < 3; channel++) {
      within[channel].push(edges.data[inside * 4 + channel] ?? 0);
      beyond[channel].push(edges.data[outside * 4 + channel]);
    }
  }
  // A line printed on the page looks the same on both sides; the end of the paper does not.
  // The middle value, so that print next to the line does not pass for a different surface.
  const step = within[0].length ? Math.max(...within.map((values, channel) => Math.abs(middle(values) - middle(beyond[channel])))) : 0;
  const end = 0.55 + 0.45 * Math.min(1, step / 9);
  return { real: (real / steps) * end, light: light / steps };
}

/** Fit each side again to the edge it lies on, finer than the one pixel and one degree of the search. */
function refine(edges: Edges, quad: Point[]): Point[] {
  const { width, height, gx, gy, force } = edges;
  const sides = quad.map((a, side) => {
    const b = quad[(side + 1) % 4];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = -(b.y - a.y) / long;
    const ny = (b.x - a.x) / long;
    const read = (x: number, y: number) => {
      const px = Math.round(x);
      const py = Math.round(y);
      if (px < 0 || py < 0 || px >= width || py >= height) return 0;
      const at = py * width + px;
      const size = Math.hypot(gx[at], gy[at]) || 1;
      // The raw size: `force` is capped, so a strong edge would have no single peak.
      return force[at] > 0.25 && Math.abs(gx[at] * nx + gy[at] * ny) > size * 0.85 ? size : 0;
    };
    // How far the real edge is from the line at each place, as a slope and a shift.
    let points: { part: number; off: number }[] = [];
    for (let step = 0; step < 48; step++) {
      const part = 0.04 + (0.92 * step) / 47;
      const x = a.x + (b.x - a.x) * part;
      const y = a.y + (b.y - a.y) * part;
      const seen = Array.from({ length: 11 }, (_, off) => read(x + nx * (off - 5), y + ny * (off - 5)));
      let sum = 0;
      let all = 0;
      const top = Math.max(...seen);
      if (!top) continue;
      const peak = seen.indexOf(top);
      for (let off = Math.max(0, peak - 1); off <= Math.min(10, peak + 1); off++) {
        sum += (off - 5) * seen[off];
        all += seen[off];
      }
      points.push({ part, off: sum / all });
    }
    let shift = 0;
    let slope = 0;
    for (let pass = 0; pass < 4 && points.length > 14; pass++) {
      const w = points.length;
      let wx = 0;
      let wy = 0;
      let wxx = 0;
      let wxy = 0;
      for (const { part, off } of points) {
        wx += part;
        wy += off;
        wxx += part * part;
        wxy += part * off;
      }
      const base = w * wxx - wx * wx;
      if (Math.abs(base) < 1e-6) break;
      slope = (w * wxy - wx * wy) / base;
      shift = (wy - slope * wx) / w;
      const near = points.filter(({ part, off }) => Math.abs(off - shift - slope * part) < 3 - pass * 0.6);
      if (near.length < 14) break;
      points = near;
    }
    const from = { x: a.x + nx * shift, y: a.y + ny * shift };
    const to = { x: b.x + nx * (shift + slope), y: b.y + ny * (shift + slope) };
    const reach = Math.hypot(to.x - from.x, to.y - from.y);
    const line = { nx: -(to.y - from.y) / reach, ny: (to.x - from.x) / reach };
    return { ...line, far: from.x * line.nx + from.y * line.ny, angle: 0, votes: 0, border: false };
  });
  const next = sides.map((side, at) => cross(sides[(at + 3) % 4], side));
  const fits = next.every((point, at) => point && Math.hypot(point.x - quad[at].x, point.y - quad[at].y) < 9);
  return fits && convex(next as Point[]) ? (next as Point[]) : quad;
}

/** Start at the corner nearest the top left of the photo, clockwise. */
function ordered(quad: Point[]): Point[] {
  const turned = area(quad) < 0 ? [...quad].reverse() : quad;
  let first = 0;
  turned.forEach((point, at) => {
    if (point.x + point.y < turned[first].x + turned[first].y) first = at;
  });
  return turned.map((_, at) => turned[(at + first) % 4]);
}

/** Find the sheet of paper in a small photo. Null when nothing looks like one. */
export function findPage(photo: Pixels): Found | null {
  const { width, height } = photo;
  const edges = edgesOf(photo);
  const found = linesOf(edges, 26);
  const lines: Line[] = [
    ...found,
    { nx: 1, ny: 0, far: 0, angle: 0, votes: 0, border: true },
    { nx: 1, ny: 0, far: width - 1, angle: 0, votes: 0, border: true },
    { nx: 0, ny: 1, far: 0, angle: 90, votes: 0, border: true },
    { nx: 0, ny: 1, far: height - 1, angle: 90, votes: 0, border: true },
  ];
  // Pairs that can be opposite sides of a sheet.
  const pairs: { a: Line; b: Line; angle: number }[] = [];
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i];
      const b = lines[j];
      if (apart(a.angle, b.angle) > 32) continue;
      const middle = { x: width / 2, y: height / 2 };
      // Distance between them, measured across the middle of the photo.
      const gap = Math.abs(a.nx * middle.x + a.ny * middle.y - a.far - Math.sign(a.nx * b.nx + a.ny * b.ny) * (b.nx * middle.x + b.ny * middle.y - b.far));
      if (gap < Math.min(width, height) * 0.14) continue;
      pairs.push({ a, b, angle: a.angle });
    }
  const whole = width * height;
  const spill = Math.max(width, height) * 0.02;
  const cache = new Map<string, { real: number; light: number }>();
  const side = (a: Point, b: Point) => {
    const key = `${a.x.toFixed(1)},${a.y.toFixed(1)},${b.x.toFixed(1)},${b.y.toFixed(1)}`;
    let known = cache.get(key);
    if (!known) cache.set(key, (known = support(edges, a, b)));
    return known;
  };
  let best: { quad: Point[]; score: number; sure: number } | null = null;
  for (let i = 0; i < pairs.length; i++)
    for (let j = i + 1; j < pairs.length; j++) {
      const one = pairs[i];
      const two = pairs[j];
      if (apart(one.angle, two.angle) < 48) continue;
      const sides = [one.a, two.a, one.b, two.b];
      if (sides.filter((line) => line.border).length > 2) continue;
      const raw = sides.map((line, at) => cross(line, sides[(at + 1) % 4]));
      if (raw.some((point) => !point || point.x < -spill || point.y < -spill || point.x > width + spill || point.y > height + spill)) continue;
      const quad = ordered(raw as Point[]);
      const part = area(quad) / whole;
      if (part < 0.06 || !convex(quad)) continue;
      let real = 0;
      let light = 0;
      let worst = 1;
      for (let at = 0; at < 4; at++) {
        const a = quad[at];
        const b = quad[(at + 1) % 4];
        const edge = (value: number, end: number) => Math.abs(value - end) < 1.5;
        const border = (edge(a.x, 0) && edge(b.x, 0)) || (edge(a.y, 0) && edge(b.y, 0)) || (edge(a.x, width - 1) && edge(b.x, width - 1)) || (edge(a.y, height - 1) && edge(b.y, height - 1));
        const now = border ? { real: 0.45, light: 0.3 } : side(a, b);
        real += now.real / 4;
        light += now.light / 4;
        worst = Math.min(worst, now.real);
      }
      const sure = real * 0.6 + worst * 0.4;
      const score = sure * (1 + 0.35 * Math.max(-0.5, light)) * (0.55 + 0.45 * Math.min(1, Math.sqrt(part) * 1.25));
      if (!best || score > best.score) best = { quad, score, sure };
    }
  if (!best || best.sure < 0.57) return null;
  const held = (value: number) => Math.max(0, Math.min(1, value));
  return {
    // Pixel centres sit half a pixel in.
    quad: refine(edges, best.quad).map(({ x, y }) => ({ x: held((x + 0.5) / width), y: held((y + 0.5) / height) })) as Quad,
    sure: best.sure,
  };
}
