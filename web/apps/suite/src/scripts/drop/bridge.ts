/** The line between the two devices: it fills with the progress and files fly along it. */
import type { DeviceKind } from "../../lib/drop/protocol";
import { $, drawing } from "../ui";

const FACE = '<g class="eyes"><circle cx="-13" r="5"/><circle cx="13" r="5"/></g>';
const BODIES: Record<DeviceKind, string> = {
  phone: `<rect x="35" y="8" width="50" height="94" rx="12" fill="#17151f"/><rect x="40" y="14" width="40" height="82" rx="7" class="screen"/><g transform="translate(60 48) scale(.78)">${FACE}</g><path class="mouth" d="M53 62q7 6 14 0"/>`,
  tablet: `<rect x="22" y="8" width="76" height="94" rx="12" fill="#17151f"/><rect x="28" y="14" width="64" height="82" rx="7" class="screen"/><g transform="translate(60 48)">${FACE}</g><path class="mouth" d="M51 62q9 8 18 0"/>`,
  computer: `<rect x="14" y="16" width="92" height="66" rx="10" fill="#17151f"/><rect x="20" y="22" width="80" height="54" rx="5" class="screen"/><path d="M4 86h112l-5 11a6 6 0 0 1-5 3H14a6 6 0 0 1-5-3z" fill="#17151f"/><g transform="translate(60 43)">${FACE}</g><path class="mouth" d="M51 57q9 8 18 0"/>`,
};
export const face = (kind: DeviceKind): SVGSVGElement => drawing("0 0 120 110", BODIES[kind]);

const PAPER = "M-13-16H6l8 8v24h-27z";
const FOLD = "M6-16v8h8z";
const COLORS: [test: RegExp, color: string][] = [
  [/^image\//, "#e8442e"],
  [/^video\//, "#4b3fd0"],
  [/^audio\//, "#ff7fb2"],
  [/^text\/|pdf|document|sheet|presentation/, "#0f7a3d"],
];
export const colorOf = (type: string): string => COLORS.find(([test]) => test.test(type))?.[1] ?? "#ffd23f";

export interface Flow {
  way: "in" | "out";
  progress: number;
  speed: number;
  type: string;
}
interface Flight {
  node: SVGElement;
  at: number;
  way: "in" | "out";
}
const TRIP = 1500;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

export function makeBridge() {
  const root = $("#bridge");
  const fill = $<SVGPathElement>("#fill");
  const sky = $<SVGGElement>("#flights");
  const length = fill.getTotalLength();
  const flights = new Set<Flight>();
  let flow: Flow | null = null;
  let frame = 0;
  let last = 0;

  function launch(way: "in" | "out", type: string, now: number) {
    const holder = drawing("0 0 1 1", `<g><path d="${PAPER}" fill="${colorOf(type)}"/><path d="${FOLD}" fill="#17151f" opacity=".35"/></g>`);
    const node = holder.firstElementChild as SVGElement;
    sky.append(node);
    flights.add({ node, at: now, way });
  }
  function tick(now: number) {
    // Faster connections send papers closer together: 1 MB/s is relaxed, 50 MB/s is a stream.
    const gap = flow ? Math.max(130, 620 - 120 * Math.log2(1 + flow.speed / 1e6)) : Infinity;
    if (flow && now - last > gap) {
      launch(flow.way, flow.type, now);
      last = now;
    }
    for (const flight of flights) {
      const t = (now - flight.at) / TRIP;
      if (t >= 1) {
        flight.node.remove();
        flights.delete(flight);
        gulp(flight.way === "out" ? "them" : "me");
        continue;
      }
      const eased = t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
      const along = flight.way === "out" ? eased : 1 - eased;
      const { x, y } = fill.getPointAtLength(along * length);
      const size = Math.min(1, t * 6, (1 - t) * 6);
      flight.node.setAttribute("transform", `translate(${x} ${y - Math.sin(t * Math.PI) * 14}) rotate(${Math.sin(t * 9 + flight.at) * 16}) scale(${size * 1.15})`);
    }
    frame = flow || flights.size ? requestAnimationFrame(tick) : 0;
  }
  function gulp(id: "me" | "them") {
    $(`#${id} svg`).animate([{ transform: "scale(1)" }, { transform: "scale(1.07,.94)" }, { transform: "scale(1)" }], { duration: 260, easing: "ease-out" });
  }
  const start = () => {
    if (!frame && !calm.matches) frame = requestAnimationFrame(tick);
  };
  return {
    set(next: Flow | null) {
      flow = next;
      root.dataset.way = next?.way ?? "";
      const done = next?.progress ?? 0;
      fill.style.strokeDasharray = `${done} 1`;
      // What arrives fills the line from the other end.
      fill.style.strokeDashoffset = next?.way === "in" ? String(done - 1) : "0";
      if (next) start();
    },
    /** One paper for something too quick to stream, such as a text. */
    toss(way: "in" | "out", type: string) {
      if (calm.matches || root.hidden) return;
      launch(way, type, performance.now());
      start();
    },
    cheer(id: "me" | "them") {
      const end = $(`#${id}`);
      end.classList.remove("yay");
      void end.offsetWidth;
      end.classList.add("yay");
    },
  };
}
