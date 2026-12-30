import { linesOf, type Cue, type Shape } from "./cues";

export type Look = "outline" | "box" | "pop";
export interface Style {
  look: Look;
  /** Colour of the text, or of the spoken word in `pop`. */
  color: string;
  /** Height of the letters, in hundredths of the short side of the picture. */
  size: number;
  /** Centre of the text, from 0 at the top to 1 at the bottom. */
  place: number;
}
export const PLAIN: Style = { look: "outline", color: "#ffffff", size: 6, place: 0.86 };

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const FONT = "Holi Caption";
const DARK = "#17151f";

/** Draws a subtitle. The preview and the finished video both use this, so they match. */
export function drawCaption(pen: Pen, width: number, height: number, cue: Cue, time: number, style: Style, shape: Shape): void {
  let lines = linesOf(cue, shape);
  if (!lines.length || !cue.words.length) return;
  let size = (Math.min(width, height) * style.size) / 100;
  const text = (line: typeof lines[number]) => line.map((word) => word.text).join(" ");
  const weight = style.look === "pop" ? 800 : 650;
  const set = () => (pen.font = `${weight} ${size}px "${FONT}", system-ui, sans-serif`);
  const widest = () => Math.max(...lines.map((line) => pen.measureText(text(line)).width));
  pen.save();
  set();
  const room = width * 0.9;
  // Narrow pictures take one more line before the letters shrink.
  if (widest() > room && cue.words.length > 1) {
    const all = lines.flat();
    const made: typeof lines = [[]];
    for (const word of all) {
      const now = made[made.length - 1];
      if (now.length && pen.measureText(text([...now, word])).width > room) made.push([word]);
      else now.push(word);
    }
    if (made.length <= 3) lines = made;
  }
  const over = widest() / room;
  if (over > 1) {
    size /= over;
    set();
  }
  pen.textAlign = "left";
  pen.textBaseline = "middle";
  pen.lineJoin = "round";
  const step = size * (style.look === "box" ? 1.5 : 1.28);
  const tall = step * lines.length;
  const middle = Math.min(Math.max(height * style.place, tall / 2 + height * 0.02), height * 0.98 - tall / 2);
  const spoken = style.look === "pop" ? [...cue.words].reverse().find((word) => word.start <= time + 0.02) ?? cue.words[0] : null;
  lines.forEach((line, at) => {
    const whole = text(line);
    const wide = pen.measureText(whole).width;
    const left = (width - wide) / 2;
    const y = middle - tall / 2 + step * (at + 0.5);
    if (style.look === "box") {
      pen.fillStyle = "#17151fd9";
      pen.beginPath();
      pen.roundRect(left - size * 0.45, y - step / 2, wide + size * 0.9, step + 0.5, size * 0.22);
      pen.fill();
    } else {
      pen.lineWidth = size * (style.look === "pop" ? 0.26 : 0.18);
      pen.strokeStyle = DARK;
      pen.strokeText(whole, left, y);
    }
    pen.fillStyle = style.look === "pop" ? "#ffffff" : style.color;
    pen.fillText(whole, left, y);
    if (spoken && line.includes(spoken)) {
      const before = line.slice(0, line.indexOf(spoken)).map((word) => `${word.text} `).join("");
      pen.fillStyle = style.color;
      pen.fillText(spoken.text, left + pen.measureText(before).width, y);
    }
  });
  pen.restore();
}
