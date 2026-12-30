/** SVG path data as absolute moves, lines and cubic curves. */
export type Segment = ["M" | "L", number, number] | ["C", number, number, number, number, number, number] | ["Z"];

const COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function numbers(source: string, arc: boolean): number[] {
  const found: number[] = [];
  const reader = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
  let at = 0;
  while (at < source.length) {
    // Arc flags are single digits and may touch the number that follows.
    if (arc && (found.length % 7 === 3 || found.length % 7 === 4)) {
      const flag = /^[\s,]*([01])/.exec(source.slice(at, at + 12));
      if (!flag) break;
      found.push(Number(flag[1]));
      at += flag[0].length;
      continue;
    }
    reader.lastIndex = at;
    const match = reader.exec(source);
    if (!match) break;
    found.push(Number(match[0]));
    at = reader.lastIndex;
  }
  return found;
}

/** An elliptical arc as cubic curves, following the SVG implementation notes. */
function arc(x0: number, y0: number, [a, b, turn, large, sweep]: number[], x: number, y: number): Segment[] {
  let rx = Math.abs(a);
  let ry = Math.abs(b);
  if (!rx || !ry) return [["L", x, y]];
  if (x0 === x && y0 === y) return [];
  const phi = (turn * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  const grow = (px / rx) ** 2 + (py / ry) ** 2;
  if (grow > 1) {
    rx *= Math.sqrt(grow);
    ry *= Math.sqrt(grow);
  }
  const under = (rx * py) ** 2 + (ry * px) ** 2;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, ((rx * ry) ** 2 - under) / under));
  const qx = (k * rx * py) / ry;
  const qy = (-k * ry * px) / rx;
  const cx = cos * qx - sin * qy + (x0 + x) / 2;
  const cy = sin * qx + cos * qy + (y0 + y) / 2;
  const from = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let sweepBy = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
  if (sweep && sweepBy < 0) sweepBy += Math.PI * 2;
  if (!sweep && sweepBy > 0) sweepBy -= Math.PI * 2;
  const parts = Math.max(1, Math.ceil(Math.abs(sweepBy) / (Math.PI / 2) - 1e-6));
  const step = sweepBy / parts;
  const h = (4 / 3) * Math.tan(step / 4);
  const place = (ux: number, uy: number): [number, number] => [
    cx + cos * rx * ux - sin * ry * uy,
    cy + sin * rx * ux + cos * ry * uy,
  ];
  const curves: Segment[] = [];
  for (let at = 0; at < parts; at++) {
    const s = from + step * at;
    const e = s + step;
    const end = at === parts - 1 ? ([x, y] as [number, number]) : place(Math.cos(e), Math.sin(e));
    curves.push([
      "C",
      ...place(Math.cos(s) - h * Math.sin(s), Math.sin(s) + h * Math.cos(s)),
      ...place(Math.cos(e) + h * Math.sin(e), Math.sin(e) - h * Math.cos(e)),
      ...end,
    ]);
  }
  return curves;
}

export function segments(d: string): Segment[] {
  const out: Segment[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  /** Last control point, which S and T mirror. */
  type Mirror = { x: number; y: number; kind: string } | null;
  let mirror = null as Mirror;
  for (const [, letter, rest] of d.matchAll(/([a-z])([^a-df-z]*)/gi)) {
    const kind = letter.toUpperCase();
    const size = COUNT[kind];
    if (size === undefined) throw new Error(`Path command ${letter}`);
    if (kind === "Z") {
      out.push(["Z"]);
      x = startX;
      y = startY;
      mirror = null;
      continue;
    }
    const all = numbers(rest, kind === "A");
    for (let at = 0; at + size <= all.length; at += size) {
      const n = all.slice(at, at + size);
      const by = letter === kind ? 0 : 1;
      const abs = (from: number) => {
        for (let i = from; i < size; i += 2) {
          n[i] += by * x;
          n[i + 1] += by * y;
        }
      };
      let next = null as Mirror;
      if (kind === "M" || kind === "L") {
        abs(0);
        // Pairs after the first of an M are lines.
        out.push([kind === "M" && at === 0 ? "M" : "L", n[0], n[1]]);
        if (kind === "M" && at === 0) [startX, startY] = n;
        [x, y] = n;
      } else if (kind === "H" || kind === "V") {
        if (kind === "H") x = n[0] + by * x;
        else y = n[0] + by * y;
        out.push(["L", x, y]);
      } else if (kind === "A") {
        abs(5);
        out.push(...arc(x, y, n, n[5], n[6]));
        [x, y] = n.slice(5);
      } else if (kind === "C" || kind === "S") {
        abs(0);
        const first: [number, number] =
          kind === "C" ? [n[0], n[1]] : mirror?.kind === "C" ? [2 * x - mirror.x, 2 * y - mirror.y] : [x, y];
        const [bx, byy, ex, ey] = kind === "C" ? n.slice(2) : n;
        out.push(["C", ...first, bx, byy, ex, ey]);
        next = { x: bx, y: byy, kind: "C" };
        x = ex;
        y = ey;
      } else {
        abs(0);
        const [qx, qy]: number[] =
          kind === "Q" ? n : mirror?.kind === "Q" ? [2 * x - mirror.x, 2 * y - mirror.y] : [x, y];
        const [ex, ey] = kind === "Q" ? n.slice(2) : n;
        out.push(["C", x + (2 * (qx - x)) / 3, y + (2 * (qy - y)) / 3, ex + (2 * (qx - ex)) / 3, ey + (2 * (qy - ey)) / 3, ex, ey]);
        next = { x: qx, y: qy, kind: "Q" };
        x = ex;
        y = ey;
      }
      mirror = next;
    }
  }
  return out;
}
