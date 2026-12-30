import { kindOf, type Data } from "../../lib/qr/content";
import type { Design } from "../../lib/qr/design";
import { sceneOf } from "../../lib/qr/engine";
import { toSvg } from "../../lib/qr/scene";

let count = 0;

/** A finished code as an element, for lists and details. */
export function thumbnail(code: { kind: string; data: Data; design: Design }, plain = false): SVGSVGElement {
  const design = plain ? { ...code.design, label: "none" as const } : code.design;
  const holder = document.createElement("template");
  holder.innerHTML = toSvg(sceneOf(kindOf(code.kind).build(code.data), design), `mini${++count}`);
  const svg = holder.content.firstElementChild as SVGSVGElement;
  svg.setAttribute("aria-hidden", "true");
  return svg;
}
