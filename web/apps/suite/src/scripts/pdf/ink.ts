import { hiddenLines, numberLine, plainLetters, TINTS, waterLines, waterMarks, type Line, type Reading, type Water } from "../../lib/pdf/ink";
import type { Item, Mark } from "../../lib/pdf/plan";
import type { Measure } from "../../lib/pdf/text";
import type { PageSize } from "../../lib/pdf/view";
import { t } from "../../lib/i18n";
import { $ } from "../ui";
import { arts, writeText, type Drawn } from "./arts";
import { readingOf } from "./readings";
import { app } from "./state";

/** Numbers, watermarks and the words read in scans: the same places for the preview and for the file. */
const ruler = document.createElement("canvas").getContext("2d")!;
export const measure: Measure = (text, family) => {
  ruler.font = `100px ${family}`;
  return ruler.measureText(text).width / 100;
};
const bold = (text: string) => {
  ruler.font = "bold 100px Helvetica, Arial, sans-serif";
  return ruler.measureText(text).width / 100;
};

let drawn: { key: string; art: Drawn } | null = null;
/** The watermark as a picture: a logo, or letters that PDF readers do not carry. */
export function waterArt({ art, text, tint }: Water): Drawn | null {
  if (art) return arts.get(art) ?? null;
  if (!text.trim() || plainLetters(text)) return null;
  const key = `${tint} ${text}`;
  if (drawn?.key !== key) drawn = { key, art: writeText(text, `rgb(${TINTS[tint].map((part) => part * 255).join(" ")})`) };
  return drawn.art;
}
export interface Ink {
  lines: Line[];
  marks: Mark[];
}
/** `at` is the place of the page in the whole document. */
export function inkOf(item: Item, at: number, total: number, page: PageSize, plain = false): Ink {
  const { numbers, water, words } = app.state.settings;
  const lines: Line[] = [];
  const marks: Mark[] = [];
  const reading: Reading | undefined = words ? readingOf(item) : undefined;
  if (reading) lines.push(...hiddenLines(reading));
  if (plain) return { lines, marks };
  if (water) {
    const art = waterArt(water);
    if (art) marks.push(...waterMarks(water, page, item.turn, art.canvas.width / art.canvas.height));
    else if (!water.art) lines.push(...waterLines(water, page, item.turn, bold));
  }
  const number = numbers && numberLine(numbers, at, total, page, item.turn, (now, last) => t("Página {0} de {1}", now, last));
  if (number) lines.push(number);
  return { lines, marks };
}

const layer = $<SVGSVGElement>("#written");
let shown = "";
export function drawInk(item: Item | null, page: PageSize): void {
  const { items, settings: { numbers, water } } = app.state;
  const at = items.findIndex((one) => one.id === item?.id);
  const read = item && app.mode === "read" ? readingOf(item) : undefined;
  const key = JSON.stringify([at, items.length, page, item?.turn, numbers, water, read?.words.length, read?.turn, read?.text.length]);
  if (key === shown) return;
  shown = key;
  layer.setAttribute("viewBox", `0 0 ${page.width} ${page.height}`);
  const make = (name: string, look: Record<string, string | number>, text = "") => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [one, value] of Object.entries(look)) node.setAttribute(one, String(value));
    node.textContent = text;
    return node;
  };
  if (!item) return layer.replaceChildren();
  const { lines, marks } = inkOf(item, at, items.length, page);
  const url = water && waterArt(water)?.url;
  layer.replaceChildren(
    ...(read?.turn === item.turn ? read.words.map((word) => make("rect", { class: "read", x: word.x * page.width, y: word.y * page.height, width: word.width * page.width, height: word.height * page.height, rx: 1.5 })) : []),
    ...marks.map((mark) => make("image", { href: url ?? "", opacity: water!.alpha / 100, x: mark.x * page.width, y: mark.y * page.height, width: mark.width * page.width, height: mark.height * page.height })),
    ...lines.filter((line) => !line.hidden).map((line) =>
      make("text", {
        transform: `translate(${line.x * page.width} ${line.y * page.height}) rotate(${-line.angle})`, "font-size": line.size, "font-weight": line.bold ? 700 : 400,
        "text-anchor": ["start", "middle", "end"][line.anchor * 2], fill: `rgb(${line.color.map((part) => Math.round(part * 255)).join(" ")})`, opacity: line.alpha,
      }, line.text)),
  );
}
