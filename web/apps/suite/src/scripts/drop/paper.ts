import { drawing } from "../ui";

const KINDS: [test: RegExp, color: string, ink: string][] = [
  [/^image\//, "#ff7a59", "#17151f"],
  [/^video\//, "#b9a4ff", "#17151f"],
  [/^audio\//, "#ff7fb2", "#17151f"],
  [/pdf/, "#e8442e", "#ffffff"],
  [/zip|compressed|rar|7z/, "#ffd23f", "#17151f"],
  [/^text\/|document|sheet|presentation|word|excel/, "#6cb8ff", "#17151f"],
];
const kindOf = (type: string) => KINDS.find(([test]) => test.test(type)) ?? [null, "#d9d5e6", "#17151f"];
export const colorOf = (type: string): string => kindOf(type)[1];

/** A sheet with the file's extension on it. */
export function paper(file: { name: string; type: string }, size: number): SVGSVGElement {
  const [, color, ink] = kindOf(file.type);
  const sheet = drawing("0 0 40 48", `<path d="M5 0h21l12 12v31a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5a5 5 0 0 1 5-5Z" fill="${color}"/><path d="M26 0l12 12H30a4 4 0 0 1-4-4Z" fill="#17151f" opacity=".28"/><text x="19" y="38" text-anchor="middle" font-size="11.5" font-weight="800" fill="${ink}"></text>`, size);
  sheet.querySelector("text")!.textContent = (/\.([a-z0-9]{1,4})$/i.exec(file.name)?.[1] ?? "").toUpperCase();
  sheet.classList.add("paper");
  return sheet;
}
