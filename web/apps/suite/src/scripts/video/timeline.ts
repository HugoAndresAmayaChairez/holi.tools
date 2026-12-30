import { t } from "../../lib/i18n";
import { clock, readClock } from "../../lib/video/plan";
import { $ } from "../ui";

export interface Cut {
  start: number;
  end: number;
}
/** Shortest piece worth keeping, in seconds. */
const LEAST = 0.1;

/**
 * The strip with two edges to keep a part of a recording. It draws what it is
 * given and reports what the person does; the page owns the values.
 */
export class Timeline {
  private duration = 1;
  private cut: Cut = { start: 0, end: 1 };
  private track = $("#track");
  private edges = { start: $("#edge-start"), end: $("#edge-end") };
  private inputs = { start: $<HTMLInputElement>("#time-start"), end: $<HTMLInputElement>("#time-end") };

  constructor(private on: { cut(cut: Cut, settled: boolean): void; seek(time: number): void }) {
    this.track.addEventListener("pointerdown", (event) => this.drag(event));
    for (const side of ["start", "end"] as const) {
      this.edges[side].addEventListener("keydown", (event) => {
        const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
        if (event.key !== "Home" && event.key !== "End" && !way) return;
        event.preventDefault();
        event.stopPropagation();
        this.move(side, way ? this.cut[side] + way * (event.shiftKey ? 1 : 0.1) : event.key === "Home" ? 0 : this.duration, true);
      });
      const input = this.inputs[side];
      const commit = () => {
        const time = readClock(input.value);
        // Leaving the field without a change must not round the cut.
        if (Number.isFinite(time) && input.value.trim() !== clock(this.cut[side])) this.move(side, time, true);
        input.value = clock(this.cut[side]);
      };
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (event) => { if (event.key === "Enter") commit(); });
      input.addEventListener("focus", () => input.select());
    }
  }

  move(side: "start" | "end", time: number, settled: boolean): void {
    const next = { ...this.cut };
    const least = Math.min(LEAST, this.duration);
    if (side === "start") next.start = Math.max(0, Math.min(time, next.end - least));
    else next.end = Math.min(this.duration, Math.max(time, next.start + least));
    this.on.cut(next, settled);
    this.on.seek(next[side]);
  }

  private drag(event: PointerEvent): void {
    if (event.button) return;
    const { left, width } = this.track.getBoundingClientRect();
    const target = event.target as Element;
    const side = target.closest("#edge-start") ? "start" : target.closest("#edge-end") ? "end" : null;
    const timeAt = (x: number) => ((x - left) / width) * this.duration;
    const inside = (x: number) => Math.max(0, Math.min(this.duration, timeAt(x)));
    // Hold the edge where it was grabbed, so it does not jump.
    const slip = side ? this.cut[side] - timeAt(event.clientX) : 0;
    const go = (at: PointerEvent, settled: boolean) => (side ? this.move(side, timeAt(at.clientX) + slip, settled) : this.on.seek(inside(at.clientX)));
    let moved = !side;
    if (!side) go(event, false);
    this.track.setPointerCapture(event.pointerId);
    const move = (at: PointerEvent) => { moved = true; go(at, false); };
    const end = (at: PointerEvent) => {
      this.track.removeEventListener("pointermove", move);
      this.track.removeEventListener("pointerup", end);
      this.track.removeEventListener("pointercancel", end);
      // A cancelled gesture reports no useful place: keep the last one.
      if (moved && side) this.on.cut(this.cut, true);
      else if (moved && at.type === "pointerup") go(at, true);
    };
    this.track.addEventListener("pointermove", move);
    this.track.addEventListener("pointerup", end);
    this.track.addEventListener("pointercancel", end);
  }

  draw(duration: number, cut: Cut): void {
    this.duration = duration;
    this.cut = cut;
    this.track.style.setProperty("--a", String(cut.start / duration));
    this.track.style.setProperty("--b", String(cut.end / duration));
    for (const side of ["start", "end"] as const) {
      const edge = this.edges[side];
      edge.setAttribute("aria-valuemin", "0");
      edge.setAttribute("aria-valuemax", duration.toFixed(1));
      edge.setAttribute("aria-valuenow", cut[side].toFixed(1));
      edge.setAttribute("aria-valuetext", clock(cut[side]));
      if (document.activeElement !== this.inputs[side]) this.inputs[side].value = clock(cut[side]);
    }
    $("#length").textContent = t("Dura {0}", clock(cut.end - cut.start));
  }
  head(time: number): void {
    this.track.style.setProperty("--p", String(Math.max(0, Math.min(1, time / this.duration))));
  }

  /** Paint the frames and the sound of the open file. */
  paint(strip: ImageBitmap | undefined, peaks: Float32Array | undefined): void {
    const { width, height } = this.track.getBoundingClientRect();
    if (!width) return;
    const scale = Math.min(2, devicePixelRatio || 1);
    const film = $<HTMLCanvasElement>("#strip");
    film.width = Math.round(width * scale);
    film.height = Math.round(height * scale);
    const pen = film.getContext("2d")!;
    if (strip) {
      // Show as many whole frames as fit, taken evenly from the strip.
      const COUNT = 24;
      const cell = strip.width / COUNT;
      const shown = Math.max(1, Math.min(COUNT, Math.ceil(film.width / ((film.height * cell) / strip.height))));
      const step = film.width / shown;
      const wide = Math.min(cell, (strip.height * step) / film.height);
      for (let at = 0; at < shown; at++) {
        const from = Math.min(COUNT - 1, Math.floor(((at + 0.5) / shown) * COUNT));
        pen.drawImage(strip, from * cell + (cell - wide) / 2, 0, wide, strip.height, at * step, 0, step + 1, film.height);
      }
    }
    this.track.classList.toggle("only", !strip);
    const wave = $<HTMLCanvasElement>("#waves");
    wave.width = film.width;
    wave.height = Math.round(film.height * (strip ? 0.46 : 1));
    if (!peaks) return;
    const ink = wave.getContext("2d")!;
    if (strip) {
      const shade = ink.createLinearGradient(0, 0, 0, wave.height);
      shade.addColorStop(0, "#17151f00");
      shade.addColorStop(1, "#17151fcc");
      ink.fillStyle = shade;
      ink.fillRect(0, 0, wave.width, wave.height);
    }
    ink.fillStyle = strip ? "#ffffffd9" : "#8fc4f5";
    const bar = 3 * scale;
    const bars = Math.floor(wave.width / bar);
    for (let at = 0; at < bars; at++) {
      let top = 0;
      const to = Math.max(Math.floor((at / bars) * peaks.length) + 1, Math.floor(((at + 1) / bars) * peaks.length));
      for (let i = Math.floor((at / bars) * peaks.length); i < to; i++) top = Math.max(top, peaks[i] ?? 0);
      const tall = Math.max(scale, top * wave.height * 0.86);
      ink.fillRect(at * bar, strip ? wave.height - tall : (wave.height - tall) / 2, 2 * scale, tall);
    }
  }
}
