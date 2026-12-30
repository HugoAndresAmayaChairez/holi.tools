import type { Crop } from "./plan";

export interface Point {
  x: number;
  y: number;
}
/** A face, measured from 0 to 1 on the photo. */
export interface Face {
  box: Crop;
  /** Eyes as they appear, left to right; then nose and corners of the mouth. */
  eyes: [Point, Point];
  nose: Point;
  mouth: [Point, Point];
  score: number;
}
/** Side of the square picture the face model takes. */
export const FACE_SIDE = 640;

const overlap = (a: Crop, b: Crop) => {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (width <= 0 || height <= 0) return 0;
  const shared = width * height;
  return shared / (a.width * a.height + b.width * b.height - shared);
};

/**
 * Read the answer of YuNet: for strides 8, 16 and 32, planes of class, object, box and points.
 * The photo was drawn from the corner of the square at `width` by `height`.
 */
export function readFaces(raw: Float32Array, width: number, height: number, least = 0.6): Face[] {
  const strides = [8, 16, 32];
  const cells = strides.map((stride) => (FACE_SIDE / stride) ** 2);
  const all = cells.reduce((sum, count) => sum + count, 0);
  const found: Face[] = [];
  let before = 0;
  strides.forEach((stride, at) => {
    const across = FACE_SIDE / stride;
    for (let cell = 0; cell < cells[at]; cell++) {
      const score = Math.sqrt(Math.max(0, raw[before + cell]) * Math.max(0, raw[all + before + cell]));
      if (score < least) continue;
      const column = cell % across;
      const row = Math.floor(cell / across);
      const box = all * 2 + (before + cell) * 4;
      const points = all * 6 + (before + cell) * 10;
      const boxWidth = (Math.exp(raw[box + 2]) * stride) / width;
      const boxHeight = (Math.exp(raw[box + 3]) * stride) / height;
      const point = (index: number): Point => ({
        x: ((raw[points + index * 2] + column) * stride) / width,
        y: ((raw[points + index * 2 + 1] + row) * stride) / height,
      });
      const face: Face = {
        box: {
          x: ((column + raw[box]) * stride) / width - boxWidth / 2,
          y: ((row + raw[box + 1]) * stride) / height - boxHeight / 2,
          width: boxWidth,
          height: boxHeight,
        },
        eyes: [point(0), point(1)],
        nose: point(2),
        mouth: [point(3), point(4)],
        score,
      };
      if (face.nose.x < 1.02 && face.nose.y < 1.02) found.push(face);
    }
    before += cells[at];
  });
  found.sort((a, b) => b.score - a.score);
  return found.filter((face, at) => !found.slice(0, at).some((other) => overlap(face.box, other.box) > 0.3));
}

/** The part to cover so that nobody can be recognised: forehead, chin and ears included. */
/** Whether a cover still hides the whole face: people move them and make them smaller. */
export function hides(cover: Crop, { box }: Face): boolean {
  const slack = box.width * 0.03;
  return (
    cover.x <= Math.max(0, box.x) + slack && cover.y <= Math.max(0, box.y) + slack &&
    cover.x + cover.width >= Math.min(1, box.x + box.width) - slack && cover.y + cover.height >= Math.min(1, box.y + box.height) - slack
  );
}
export function coverOf({ box }: Face): Crop {
  const x = Math.max(0, box.x - box.width * 0.12);
  const y = Math.max(0, box.y - box.height * 0.12);
  return { x, y, width: Math.min(1 - x, box.width * 1.24), height: Math.min(1 - y, box.height * 1.2) };
}
