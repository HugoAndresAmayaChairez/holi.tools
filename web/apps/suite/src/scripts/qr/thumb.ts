import { sceneOf } from "../../lib/qr/engine";
import { textOf, type Saved } from "../../lib/qr/library";
import { toSvg } from "../../lib/qr/scene";

let count = 0;

/** A finished code as an element, for lists and details. */
export function thumbnail(code: Pick<Saved, "kind" | "data" | "design" | "live">, plain = false): SVGSVGElement {
  const design = plain ? { ...code.design, label: "none" as const } : code.design;
  const holder = document.createElement("template");
  holder.innerHTML = toSvg(sceneOf(textOf(code), design), `mini${++count}`);
  const svg = holder.content.firstElementChild as SVGSVGElement;
  svg.setAttribute("aria-hidden", "true");
  return svg;
}
