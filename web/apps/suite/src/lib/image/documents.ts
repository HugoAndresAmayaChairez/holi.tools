import { LANG, t, type Lang } from "../i18n";
import type { Face, Point } from "./faces";
import type { Mask } from "./matte";
import type { Size } from "./plan";

/** Document photos and print sheets: measures and geometry, no pixels. Everything is in millimetres unless it says otherwise. */
export interface Doc {
  id: string;
  name: string;
  group: "mx" | "home" | "world" | "own";
  width: number;
  height: number;
  /** Allowed height of the head, from chin to the top of the hair. */
  head?: [least: number, most: number];
  /** Allowed height of the eyes over the bottom edge. */
  eyes?: [least: number, most: number];
  /** Limits of the file when it is uploaded instead of printed. */
  file?: { least: number; most: number; kb: number };
  oval?: boolean;
  gray?: boolean;
  /** The office asks for a photo without digital changes, so the background is left as it is. */
  strict?: boolean;
  note: string;
}
/**
 * Sizes asked for where each language is spoken, written in it because no other page shows them (checked December 2026).
 * France only takes photos from an approved photographer or booth, and Germany digital ones since May 2025, so neither offers its passport here.
 */
const HOME: Partial<Record<Lang, Doc[]>> = {
  pt: [
    { id: "3x4", name: "3 × 4", group: "home", width: 30, height: 40, note: "A mais pedida em escolas, empresas e cadastros. Fundo branco, de frente e sem óculos escuros." },
    { id: "5x7", name: "5 × 7", group: "home", width: 50, height: 70, note: "Para vistos e alguns documentos. No passaporte brasileiro, a foto costuma ser tirada na hora pela Polícia Federal." },
    { id: "2x2", name: "2 × 2", group: "home", width: 20, height: 20, note: "Para carteirinhas e crachás." },
  ],
  fr: [
    { id: "identite", name: "Photo d’identité", group: "home", width: 35, height: 45, head: [32, 36], note: "Pour un badge, une carte de transport ou une inscription. Pour la carte d’identité, le passeport ou le permis, la photo doit venir d’un photographe ou d’une cabine agréés." },
    { id: "cv", name: "Photo de CV", group: "home", width: 40, height: 50, note: "Une taille courante pour un CV imprimé. La photo n’est jamais obligatoire." },
  ],
  de: [
    { id: "passbild", name: "Passbild", group: "home", width: 35, height: 45, head: [32, 36], note: "Für Mitgliedskarten, Schülerausweise und Anträge auf Papier. Für Personalausweis und Reisepass gelten seit Mai 2025 nur noch digitale Fotos vom zertifizierten Studio oder aus dem Amt." },
    { id: "bewerbung", name: "Bewerbungs\u00adfoto", group: "home", width: 45, height: 60, note: "Eine übliche Größe für den Lebenslauf. Ein Foto ist keine Pflicht." },
  ],
  it: [
    { id: "fototessera", name: "Fototessera", group: "home", width: 35, height: 45, head: [32, 36], note: "Per tessere, abbonamenti e documenti. Di fronte, con sfondo bianco o chiaro e senza occhiali scuri. Controlla le regole dell’ufficio." },
    { id: "curriculum", name: "Foto per il curriculum", group: "home", width: 40, height: 50, note: "Una misura comune per il curriculum stampato. La foto non è obbligatoria." },
  ],
};
/** Sizes published by each office, or customary in photo labs in Mexico (checked December 2026). */
const MEXICO: Doc[] = [
  { id: "infantil", name: t("Infantil"), group: "mx", width: 25, height: 30, note: t("La más pedida en escuelas y trabajos.") },
  { id: "credencial", name: t("Credencial"), group: "mx", width: 35, height: 50, note: t("Para credenciales y expedientes. Algunas escuelas piden 3.5 × 4.5 cm.") },
  { id: "pasaporte-mx", name: t("Pasaporte mexicano"), group: "mx", width: 35, height: 45, note: t("De frente, sin lentes y con fondo blanco. En México la oficina suele tomar la foto en la cita; llévala si te la piden.") },
  { id: "diploma", name: t("Diploma"), group: "mx", width: 50, height: 70, note: t("Para certificados y diplomas.") },
  { id: "titulo", name: t("Título, óvalo"), group: "mx", width: 60, height: 90, oval: true, gray: true, note: t("Muchas universidades la piden en blanco y negro y con papel mate. Revisa las reglas de la tuya.") },
];
export const DOCS: Doc[] = [
  ...(HOME[LANG] ?? MEXICO),
  {
    id: "us", name: t("Visa o pasaporte de EE. UU."), group: "world", width: 51, height: 51, head: [25, 35], eyes: [28, 35], file: { least: 600, most: 1200, kb: 240 }, strict: true,
    note: t("EE. UU. rechaza fotos retocadas o editadas con IA. Tómala frente a una pared blanca y aquí solo recórtala."),
  },
  { id: "schengen", name: t("Visa Schengen"), group: "world", width: 35, height: 45, head: [32, 36], strict: true, note: t("Con fondo claro y liso. Cada consulado puede pedir algo más.") },
  { id: "own", name: t("A tu medida"), group: "own", width: 40, height: 40, note: t("Escribe el ancho y el alto que te pidieron.") },
];

export interface Paper {
  id: string;
  name: string;
  width: number;
  height: number;
}
export const PAPERS: Paper[] = [
  { id: "4x6", name: "10 × 15", width: 101.6, height: 152.4 },
  { id: "5x7", name: "13 × 18", width: 127, height: 177.8 },
  { id: "letter", name: t("Carta"), width: 215.9, height: 279.4 },
  { id: "a4", name: "A4", width: 210, height: 297 },
];

/** Where the head is, in pixels of the photo. */
export interface Head {
  crown: Point;
  chin: Point;
  /** Middle of the eyes, and how far the head leans, in radians. */
  eyes: Point;
  lean: number;
  /** The top of the hair touches the edge of the photo. */
  cropped: boolean;
}
const spin = ({ x, y }: Point, angle: number): Point => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) });

/** The face gives the chin and the lean; the silhouette gives the top of the hair. */
export function headOf(face: Face, mask: Mask | null, size: Size): Head {
  const px = ({ x, y }: Point): Point => ({ x: x * size.width, y: y * size.height });
  const [left, right] = face.eyes.map(px);
  const lean = Math.max(-0.5, Math.min(0.5, Math.atan2(right.y - left.y, right.x - left.x)));
  const eyes = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const down = spin({ x: 0, y: 1 }, lean);
  const across = spin({ x: 1, y: 0 }, lean);
  const tall = face.box.height * size.height;
  const [cornerA, cornerB] = face.mouth.map(px);
  const mouth = { x: (cornerA.x + cornerB.x) / 2, y: (cornerA.y + cornerB.y) / 2 };
  const toMouth = Math.hypot(mouth.x - eyes.x, mouth.y - eyes.y);
  // Two readings of the chin: the bottom of the box, and the usual share of eyes to mouth.
  const box = (face.box.y + face.box.height) * size.height - eyes.y;
  const toChin = (box + toMouth * 1.72) / 2;
  let up = tall * 0.62;
  let cropped = false;
  if (mask) {
    const inside = (point: Point) => {
      const x = Math.floor((point.x / size.width) * mask.width);
      const y = Math.floor((point.y / size.height) * mask.height);
      return x >= 0 && y >= 0 && x < mask.width && y < mask.height ? mask.alpha[y * mask.width + x] : -1;
    };
    const step = Math.max(1, tall / 120);
    let top = 0;
    for (const side of [-0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24]) {
      for (let far = tall * 0.2; far < tall * 1.6; far += step) {
        const at = inside({ x: eyes.x + across.x * side * tall - down.x * far, y: eyes.y + across.y * side * tall - down.y * far });
        if (at < 128) {
          if (far > top) {
            top = far;
            cropped = at === -1;
          }
          break;
        }
      }
    }
    if (top > tall * 0.3) up = top;
  }
  return {
    crown: { x: eyes.x - down.x * up, y: eyes.y - down.y * up },
    chin: { x: eyes.x + down.x * toChin, y: eyes.y + down.y * toChin },
    eyes, lean, cropped,
  };
}

/** How the photo sits behind the window of the document. */
export interface Pose {
  /** Point of the photo, in pixels, at the centre of the window. */
  x: number;
  y: number;
  /** Pixels of the photo in each millimetre. */
  scale: number;
  angle: number;
}
/** Height the head should have when nothing has been moved yet. */
export const idealHead = (doc: Doc): number => (doc.head ? (doc.head[0] + doc.head[1]) / 2 : doc.height * (doc.oval ? 0.48 : 0.6));

/**
 * The best position for a document. When the photo ends too close to the chin and no rule fixes
 * the size of the head, the head grows a little so that nothing is left empty at the bottom.
 */
export function fit(head: Head, doc: Doc, size?: Size): Pose {
  let pose = placed(head, doc, idealHead(doc));
  if (!size || doc.head) return pose;
  for (let share = 1.04; share < 1.27 && gaps(size, pose, doc).bottom; share += 0.04) pose = placed(head, doc, idealHead(doc) * share);
  return pose;
}
function placed(head: Head, doc: Doc, height: number): Pose {
  const tall = Math.hypot(head.chin.x - head.crown.x, head.chin.y - head.crown.y);
  const scale = tall / height;
  let above = (doc.height - height) * 0.4;
  if (doc.eyes) {
    const eyesDown = Math.hypot(head.eyes.x - head.crown.x, head.eyes.y - head.crown.y) / scale;
    above = Math.max(1, doc.height - (doc.eyes[0] + doc.eyes[1]) / 2 - eyesDown);
  }
  const down = spin({ x: 0, y: 1 }, head.lean);
  const far = (doc.height / 2 - above) * scale;
  return { x: head.crown.x + down.x * far, y: head.crown.y + down.y * far, scale, angle: head.lean };
}
/** Without a face, the largest centred window. */
export function cover(size: Size, doc: Doc): Pose {
  return { x: size.width / 2, y: size.height / 2, scale: Math.min(size.width / doc.width, size.height / doc.height), angle: 0 };
}

/** A point of the photo on the document, in millimetres from its top left corner. */
export function onDoc(point: Point, pose: Pose, doc: Doc): Point {
  const moved = spin({ x: point.x - pose.x, y: point.y - pose.y }, -pose.angle);
  return { x: moved.x / pose.scale + doc.width / 2, y: moved.y / pose.scale + doc.height / 2 };
}
export function onPhoto(point: Point, pose: Pose, doc: Doc): Point {
  const moved = spin({ x: (point.x - doc.width / 2) * pose.scale, y: (point.y - doc.height / 2) * pose.scale }, pose.angle);
  return { x: moved.x + pose.x, y: moved.y + pose.y };
}
export interface Measure {
  head: number;
  eyes: number;
  crown: number;
  chin: number;
}
export function measure(head: Head, pose: Pose, doc: Doc): Measure {
  const crown = onDoc(head.crown, pose, doc).y;
  const chin = onDoc(head.chin, pose, doc).y;
  return { head: chin - crown, crown, chin, eyes: doc.height - onDoc(head.eyes, pose, doc).y };
}
/** Sides of the window left without photo. */
export function gaps(size: Size, pose: Pose, doc: Doc): { bottom: boolean; around: boolean } {
  const slack = 0.3 * pose.scale;
  const corner = (x: number, y: number) => onPhoto({ x, y }, pose, doc);
  const out = (point: Point) => point.x < -slack || point.y < -slack || point.x > size.width + slack || point.y > size.height + slack;
  // An oval has no corners: look where it touches each side, and between them.
  const cut = doc.oval ? 0.147 : 0;
  const [left, right, top, end] = [doc.width * cut, doc.width * (1 - cut), doc.height * cut, doc.height * (1 - cut)];
  const low = [corner(left, end), corner(doc.width / 2, doc.height), corner(right, end)];
  return { bottom: low.some((point) => point.y > size.height + slack), around: [corner(left, top), corner(right, top), ...low].some(out) };
}

export const dpiOf = (pose: Pose): number => pose.scale * 25.4;
/** Pixels of the finished photo: what the original gives, between print quality and more than anyone needs. */
export function pixelsOf(doc: Doc, pose: Pose): Size & { dpi: number } {
  if (doc.file) {
    const side = Math.round(Math.min(doc.file.most, Math.max(doc.file.least, doc.width * pose.scale)));
    return { width: side, height: Math.round((side * doc.height) / doc.width), dpi: Math.round(side / (doc.width / 25.4)) };
  }
  const dpi = Math.round(Math.min(600, Math.max(300, dpiOf(pose))));
  return { width: Math.round((doc.width / 25.4) * dpi), height: Math.round((doc.height / 25.4) * dpi), dpi };
}

export interface SheetPlan {
  width: number;
  height: number;
  /** Top left corner of every copy that fits. */
  spots: Point[];
}
const MARGIN = 4;
export const GAP = 2;
/** As many copies as fit, turning the paper if that gives more. */
export function sheet(paper: Pick<Paper, "width" | "height">, doc: Pick<Doc, "width" | "height">, copies = Infinity): SheetPlan {
  const lay = (width: number, height: number): SheetPlan => {
    const columns = Math.floor((width - MARGIN * 2 + GAP) / (doc.width + GAP));
    const rows = Math.floor((height - MARGIN * 2 + GAP) / (doc.height + GAP));
    if (columns < 1 || rows < 1) return { width, height, spots: [] };
    const left = (width - columns * (doc.width + GAP) + GAP) / 2;
    const top = (height - rows * (doc.height + GAP) + GAP) / 2;
    const spots = Array.from({ length: columns * rows }, (_, at) => ({
      x: left + (at % columns) * (doc.width + GAP),
      y: top + Math.floor(at / columns) * (doc.height + GAP),
    }));
    return { width, height, spots };
  };
  const tall = lay(paper.width, paper.height);
  const wide = lay(paper.height, paper.width);
  const best = wide.spots.length > tall.spots.length ? wide : tall;
  return { ...best, spots: best.spots.slice(0, copies) };
}

/** Write the print size into a JPG, so that labs and programs print it at its real measure. */
export function stampDpi(jpg: Uint8Array, dpi: number): Uint8Array {
  const density = [1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255];
  if (jpg[2] === 0xff && jpg[3] === 0xe0 && jpg[6] === 0x4a && jpg[7] === 0x46) {
    const out = jpg.slice();
    out.set(density, 13);
    return out;
  }
  const head = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, ...density, 0, 0];
  const out = new Uint8Array(jpg.length + head.length - 2);
  out.set(head);
  out.set(jpg.subarray(2), head.length);
  return out;
}
