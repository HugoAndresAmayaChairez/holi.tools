export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
/** Corners as fractions of the photo: top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point];

export const FULL: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

export const area = (quad: readonly Point[]): number =>
  quad.reduce((sum, a, at) => {
    const b = quad[(at + 1) % quad.length];
    return sum + a.x * b.y - b.x * a.y;
  }, 0) / 2;

/** Every corner turns the same way, so the shape has no dents or crossed sides. */
export function convex(quad: readonly Point[]): boolean {
  return quad.every((b, at) => {
    const a = quad[(at + 3) % 4];
    const c = quad[(at + 1) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0;
  });
}

/** Move one corner inside the photo. A move that would fold the page is ignored. */
export function moveCorner(quad: Quad, at: number, to: Point): Quad {
  const held = (value: number) => Math.max(0, Math.min(1, value));
  const next = quad.map((point, index) => (index === at ? { x: held(to.x), y: held(to.y) } : point)) as Quad;
  return convex(next) && area(next) > 0.004 ? next : quad;
}
/** Move a whole side, which is how people fix a page that was cut too short. */
export function moveSide(quad: Quad, side: number, by: Point): Quad {
  const held = (value: number) => Math.max(0, Math.min(1, value));
  const next = quad.map((point, index) =>
    index === side || index === (side + 1) % 4 ? { x: held(point.x + by.x), y: held(point.y + by.y) } : point,
  ) as Quad;
  return convex(next) && area(next) > 0.004 ? next : quad;
}

/** The 3 by 3 matrix, by rows, that takes the unit square to `quad`. */
export function squareTo([a, b, c, d]: readonly Point[]): number[] {
  const dx1 = b.x - c.x;
  const dx2 = d.x - c.x;
  const dy1 = b.y - c.y;
  const dy2 = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x;
  const sy = a.y - b.y + c.y - d.y;
  const base = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / base;
  const h = (dx1 * sy - sx * dy1) / base;
  return [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y, g, h, 1];
}

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Width divided by height of the real sheet. A photo taken at an angle makes the
 * far side look shorter; the vanishing points tell how much (Zhang and He, 2007).
 */
export function ratioOf(quad: Quad, photo: Size): number {
  // Measured from the centre of the photo, where the lens points.
  const at = quad.map(({ x, y }) => ({ x: (x - 0.5) * photo.width, y: (y - 0.5) * photo.height })) as Quad;
  const [tl, tr, br, bl] = at;
  const flat = (far(tl, tr) + far(bl, br)) / (far(tl, bl) + far(tr, br));
  const m = squareTo(at);
  const [ux, vx, , uy, vy, , uz, vz] = m;
  const most = Math.max(photo.width, photo.height);
  // Almost no perspective: the sides already tell the truth and the formula would only add noise.
  if (Math.abs(uz) < 0.04 && Math.abs(vz) < 0.04) return flat;
  const f2 = -(ux * vx + uy * vy) / (uz * vz);
  // Phones see between about 45 and 100 degrees. Outside that the corners are off, so assume a usual lens.
  const lens = f2 > (0.4 * most) ** 2 && f2 < (2.2 * most) ** 2 ? f2 : (0.75 * most) ** 2;
  const ratio = Math.sqrt(((ux * ux + uy * uy) / lens + uz * uz) / ((vx * vx + vy * vy) / lens + vz * vz));
  return Number.isFinite(ratio) && ratio > flat / 2 && ratio < flat * 2 ? ratio : flat;
}

export type Paper = "auto" | "letter" | "legal" | "a4";
/** Millimetres, upright. */
export const PAPERS: Record<Exclude<Paper, "auto">, Size> = {
  letter: { width: 215.9, height: 279.4 },
  legal: { width: 215.9, height: 340 },
  a4: { width: 210, height: 297 },
};

/** The real size of the page in millimetres. In automatic, a sheet close to letter or A4 becomes exactly that. */
export function pageOf(ratio: number, paper: Paper): Size {
  const wide = ratio > 1;
  const upright = wide ? 1 / ratio : ratio;
  let size: Size;
  if (paper !== "auto") size = PAPERS[paper];
  else {
    const near = [PAPERS.letter, PAPERS.a4]
      .map((item) => ({ item, off: Math.abs(Math.log(item.width / item.height / upright)) }))
      .sort((a, b) => a.off - b.off)[0];
    if (near.off < 0.045) size = near.item;
    else {
      const width = Math.min(PAPERS.letter.width, 340 * upright);
      size = { width, height: width / upright };
    }
  }
  return wide ? { width: size.height, height: size.width } : { ...size };
}

/** Pixels for the straightened page: what the photo really holds, up to `most` on its long side. */
export function pixelsOf(quad: Quad, photo: Size, page: Size, most: number): Size {
  const [tl, tr, br, bl] = quad.map(({ x, y }) => ({ x: x * photo.width, y: y * photo.height }));
  const across = Math.max(far(tl, tr), far(bl, br)) / page.width;
  const down = Math.max(far(tl, bl), far(tr, br)) / page.height;
  const long = Math.max(page.width, page.height);
  const scale = Math.min(Math.max(across, down), most / long);
  return { width: Math.max(8, Math.round(page.width * scale)), height: Math.max(8, Math.round(page.height * scale)) };
}

/** Turn a page a quarter to the right by naming its corners again. */
export const turnQuad = ([a, b, c, d]: Quad): Quad => [d, a, b, c];
