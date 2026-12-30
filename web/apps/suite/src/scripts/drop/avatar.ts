/** Every person gets a creature: a shape and a colour that follow from their id. */
import { drawing } from "../ui";

const COLORS = ["#ffd23f", "#ff7fb2", "#6cb8ff", "#ff7a59", "#5fd39a", "#b9a4ff", "#ffb03b", "#7fe0e0"];
const SHAPES = [
  "M50 6C78 6 94 24 94 52S76 94 50 94 6 78 6 50 22 6 50 6Z",
  "M50 5l12 11 16-3 5 16 14 8-5 15 6 15-14 8-4 16-16-1-14 11-14-11-16 1-4-16-14-8 6-15-5-15 14-8 5-16 16 3Z",
  "M10 94V50a40 40 0 0 1 80 0v44l-13-9-13 9-14-9-14 9-13-9Z",
  "M30 8h40a22 22 0 0 1 22 22v40a22 22 0 0 1-22 22H30A22 22 0 0 1 8 70V30A22 22 0 0 1 30 8Z",
  "M50 8c8 0 11 8 17 18l23 40c8 14 2 26-13 26H23C8 92 2 80 10 66l23-40C39 16 42 8 50 8Z",
  "M50 92C20 74 5 57 5 37A23 23 0 0 1 50 26a23 23 0 0 1 45 11c0 20-15 37-45 55Z",
];
const MOUTHS = ["M38 66q12 11 24 0", "M42 68h16", "M44 65a6 7 0 1 0 12 0Z", "M38 64q12 16 24 0Z"];

function pick(id: string): number {
  let sum = 7;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0;
  return sum;
}
export const colorFor = (id: string): string => COLORS[pick(id) % COLORS.length];
export function avatar(id: string, size = 40): SVGSVGElement {
  const at = pick(id);
  const shape = SHAPES[(at >>> 4) % SHAPES.length];
  const mouth = MOUTHS[(at >>> 8) % MOUTHS.length];
  const face = drawing(
    "0 0 100 100",
    `<path d="${shape}" fill="${COLORS[at % COLORS.length]}"/><g class="eyes" fill="#17151f"><circle cx="37" cy="48" r="6.500"/><circle cx="63" cy="48" r="6.500"/></g><path d="${mouth}" fill="${mouth.endsWith("Z") ? "#17151f" : "none"}" stroke="#17151f" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
    size,
  );
  face.classList.add("av");
  return face;
}
