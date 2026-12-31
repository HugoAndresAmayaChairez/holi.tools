import { LOCALE, t } from "../../lib/i18n";
import { $, bindSeg, bindToggle, el, line, toast } from "../ui";
import { arts, drawTick, keep, liftInk, recall, remembers, save, setRemember, signs, trim, writeName, writeText } from "./arts";
import { HANDS, loadHands as fetchHands } from "./hands";
import { chosen, markOf, place, placeEverywhere, removeMark, swapArt } from "./sheet";
import { app, changed } from "./state";

/** The panel to make signatures and place them. */
const INKS = { black: "#17151f", blue: "#1b3a9c" };
let ink: keyof typeof INKS = "black";
let way = "draw";
let composing = false;

/* ---------- drawing ---------- */
const pad = $<HTMLCanvasElement>("#pad");
interface Point { x: number; y: number; width: number }
let strokes: Point[][] = [];

function redraw() {
  const { clientWidth, clientHeight } = pad;
  if (!clientWidth) return;
  const dots = 3;
  if (pad.width !== clientWidth * dots || pad.height !== clientHeight * dots) {
    pad.width = clientWidth * dots;
    pad.height = clientHeight * dots;
  }
  const pen = pad.getContext("2d", { willReadFrequently: true })!;
  pen.setTransform(dots, 0, 0, dots, 0, 0);
  pen.clearRect(0, 0, clientWidth, clientHeight);
  pen.strokeStyle = pen.fillStyle = INKS[ink];
  pen.lineCap = pen.lineJoin = "round";
  for (const stroke of strokes) {
    if (stroke.length === 1) {
      pen.beginPath();
      pen.arc(stroke[0].x, stroke[0].y, 1.8, 0, 7);
      pen.fill();
    }
    for (let at = 1; at < stroke.length; at++) {
      const [before, from, to] = [stroke[at - 2] ?? stroke[at - 1], stroke[at - 1], stroke[at]];
      pen.lineWidth = (from.width + to.width) / 2;
      pen.beginPath();
      pen.moveTo((before.x + from.x) / 2, (before.y + from.y) / 2);
      pen.quadraticCurveTo(from.x, from.y, (from.x + to.x) / 2, (from.y + to.y) / 2);
      if (at === stroke.length - 1) pen.lineTo(to.x, to.y);
      pen.stroke();
    }
  }
  $("#pad-hint").hidden = strokes.length > 0;
}
pad.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  pad.setPointerCapture(event.pointerId);
  const box = pad.getBoundingClientRect();
  const stroke: Point[] = [{ x: event.clientX - box.left, y: event.clientY - box.top, width: 2.4 }];
  strokes.push(stroke);
  let time = event.timeStamp;
  const move = (raw: PointerEvent) => {
    if (raw.pointerId !== event.pointerId) return;
    const parts = raw.getCoalescedEvents?.() ?? [];
    for (const at of parts.length ? parts : [raw]) {
      const last = stroke[stroke.length - 1];
      const point = { x: at.clientX - box.left, y: at.clientY - box.top };
      const far = Math.hypot(point.x - last.x, point.y - last.y);
      if (far < 1.5) continue;
      // Ink thins as the hand goes faster.
      const speed = far / Math.max(1, at.timeStamp - time);
      time = at.timeStamp;
      stroke.push({ ...point, width: last.width * 0.75 + Math.max(1.1, 3.4 - speed * 1.3) * 0.25 });
    }
    redraw();
  };
  const end = () => {
    pad.removeEventListener("pointermove", move);
    pad.removeEventListener("pointerup", end);
    pad.removeEventListener("pointercancel", end);
    drawSigner();
  };
  pad.addEventListener("pointermove", move);
  pad.addEventListener("pointerup", end);
  pad.addEventListener("pointercancel", end);
  redraw();
});

/* ---------- writing ---------- */
let hand = HANDS[0];
let hands: Promise<unknown> | null = null;
/** Handwriting fonts arrive only when somebody wants to type a signature. */
const loadHands = () =>
  (hands ??= fetchHands().catch((error) => {
    hands = null;
    throw error;
  }));
$("#hands").replaceChildren(...HANDS.map((name) => el("button", { type: "button", class: "tile", value: name, onclick: () => { hand = name; drawSigner(); } })));

/* ---------- the panel ---------- */
const typed = $<HTMLInputElement>("#typed");
const use = $<HTMLButtonElement>("#use");
const setWay = bindSeg("way", (value) => {
  way = value;
  if (way === "type") void loadHands().then(drawSigner, () => toast(t("No se pudieron cargar las letras. Revisa tu conexión.")));
  drawSigner();
  if (way === "draw") redraw();
});
const setInk = bindSeg("ink", (value) => {
  ink = value as keyof typeof INKS;
  redraw();
  drawSigner();
});
$("#pad-clear").addEventListener("click", () => {
  strokes = [];
  redraw();
  drawSigner();
});
typed.addEventListener("input", () => drawSigner());
$("#new-sign").addEventListener("click", () => {
  composing = true;
  drawSigner();
  redraw();
});
$("#close-sign").addEventListener("click", () => {
  composing = false;
  drawSigner();
});
async function adopt(canvas: HTMLCanvasElement | null) {
  if (!canvas) return toast(t("No encontramos una firma ahí. Prueba con más luz y tinta oscura."));
  const art = keep(canvas, "sign");
  signs.unshift(art.id);
  signs.splice(8);
  save();
  strokes = [];
  typed.value = "";
  composing = false;
  changed();
  await place(art);
}
use.addEventListener("click", async () => {
  if (way === "draw") return adopt(trim(pad));
  await loadHands().catch(() => undefined);
  return adopt(writeName(typed.value.trim(), `"${hand}"`, INKS[ink]));
});
$<HTMLInputElement>("#sign-photo").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    await adopt(await liftInk(file));
  } catch (error) {
    console.warn(error);
    toast(t("No pudimos abrir esa foto."));
  }
});
const setKeep = bindToggle("keep-signs", (on) => {
  setRemember(on);
  toast(on ? t("Tus firmas se quedarán en este navegador") : t("Tus firmas se borrarán al cerrar la página"));
});

const words = $<HTMLTextAreaElement>("#words");
$("#add-text").addEventListener("click", async () => {
  await place(writeText(t("Texto"), INKS[ink]));
  requestAnimationFrame(() => requestAnimationFrame(() => words.select()));
});
$("#add-date").addEventListener("click", () => void place(writeText(new Date().toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" }), INKS[ink])));
$("#add-tick").addEventListener("click", () => void place(drawTick(INKS[ink])));
words.addEventListener("input", () => swapArt(chosen, writeText(words.value || " ", INKS[ink])));
$("#mark-all").addEventListener("click", async () => {
  const placedIn = await placeEverywhere(chosen);
  toast(placedIn ? t("Listo, está en todas las páginas") : t("Ya estaba en todas las páginas"));
});
$("#mark-off").addEventListener("click", () => removeMark(chosen));

export function drawSigner(): void {
  setWay.set(way);
  setInk.set(ink);
  setKeep(remembers());
  const open = composing || !signs.length;
  $("#composer").hidden = !open;
  $("#my-signs").hidden = !signs.length;
  $("#new-sign").hidden = open;
  $("#close-sign").hidden = !signs.length;
  for (const name of ["draw", "type", "photo"]) $(`#way-${name}`).hidden = way !== name;
  use.hidden = way === "photo";
  use.disabled = way === "draw" ? !strokes.length : !typed.value.trim();
  $("#ink-box").hidden = way === "photo" && open;
  $("#hands").querySelectorAll("button").forEach((button) => {
    button.textContent = typed.value.trim() || t("Tu nombre");
    button.style.fontFamily = `"${button.value}"`;
    button.style.color = INKS[ink];
    button.setAttribute("aria-pressed", String(button.value === hand));
    button.setAttribute("aria-label", t("Letra {0}", button.value));
  });
  const list = $("#signs");
  const now = signs.join();
  if (list.dataset.now !== now) {
    list.dataset.now = now;
    list.replaceChildren(
      ...signs.map((id, at) => {
        const remove = el("button", { type: "button", class: "x", "aria-label": t("Borrar firma {0}", at + 1), onclick: () => { signs.splice(signs.indexOf(id), 1); if (signs.length) save(); else setRemember(false); drawSigner(); } });
        remove.append(line("M6 6l12 12M18 6L6 18", 16));
        return el("div", {}, el("button", { type: "button", class: "tile", "aria-label": t("Poner la firma {0} en esta página", at + 1), onclick: () => void place(arts.get(id)!) }, el("img", { src: arts.get(id)!.url, alt: "" })), remove);
      }),
    );
  }
  const mark = markOf(chosen);
  const art = mark && arts.get(mark.art);
  $("#mark-box").hidden = !mark;
  $("#words-box").hidden = art?.kind !== "text";
  $("#mark-all").hidden = app.state.items.length < 2;
  if (art?.kind === "text" && document.activeElement !== words) words.value = art.text ?? "";
}
new ResizeObserver(redraw).observe(pad);
void recall().then(changed);
