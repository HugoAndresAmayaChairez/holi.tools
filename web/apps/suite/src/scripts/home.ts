import { matches, TOOLS } from "../lib/tools";
import { $ } from "./ui";

/** The eye follows the pointer anywhere on the page. */
const word = $<SVGSVGElement>("#word");
const pupil = $<SVGGElement>("#pupil");
const EYE = { x: 640, y: 301, width: 1202 };
addEventListener("pointermove", ({ clientX, clientY }) => {
  const box = word.getBoundingClientRect();
  const scale = EYE.width / box.width;
  const x = (clientX - box.left) * scale - EYE.x;
  const y = (clientY - box.top) * scale - EYE.y;
  const far = Math.hypot(x, y) || 1;
  const reach = Math.min(46, far / 5);
  pupil.style.transform = `translate(${(x / far) * reach}px, ${(y / far) * reach}px)`;
});

const find = $<HTMLInputElement>("#find");
const cards = [...document.querySelectorAll<HTMLElement>("[data-tool]")];
find.addEventListener("input", () => {
  for (const card of cards) {
    const tool = TOOLS.find((item) => item.id === card.dataset.tool);
    card.hidden = !tool || !matches(tool, find.value);
  }
});
find.addEventListener("keydown", (event) => {
  if (event.key === "Enter") cards.find((card) => !card.hidden && card.matches("a"))?.click();
});
