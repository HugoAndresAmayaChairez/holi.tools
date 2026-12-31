import { NUMBERS, WATER_START, type Corner, type Numbers, type Tint, type Water } from "../../lib/pdf/ink";
import { askPhoto } from "../../lib/image/ask";
import { t } from "../../lib/i18n";
import { $, bindSeg, el, toast } from "../ui";
import { arts, keep } from "./arts";
import { app, set } from "./state";

/** The panels for page numbers and for the watermark. */
const numbers = (change: Partial<Numbers>, key = "") => set({ numbers: { ...(app.state.settings.numbers ?? NUMBERS), ...change } }, key);
const water = (change: Partial<Water>, key = "") => set({ water: { ...(app.state.settings.water ?? WATER_START), ...change } }, key);
/** Coming to a section says what is wanted, so it starts with something to look at. */
export const startNumbers = () => app.state.settings.numbers ?? numbers({});
export const startWater = () => app.state.settings.water ?? water({ text: t("CONFIDENCIAL") });

const pressed = (root: string, value: string) => $(root).querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === value)));
const choose = (root: string, run: (value: string) => void) =>
  $(root).addEventListener("click", (event) => {
    const button = (event.target as Element).closest("button");
    if (button) run(button.value);
  });

choose("#number-form", (form) => numbers({ form: form as Numbers["form"] }));
choose("#number-corner", (corner) => numbers({ corner: corner as Corner }));
const sizes = bindSeg("number-size", (size) => numbers({ size: Number(size) }));
const whole = (id: string, least: number, run: (value: number) => void) =>
  $(id).addEventListener("input", (event) => {
    const value = Math.round(Number((event.target as HTMLInputElement).value));
    if (value >= least && value <= 99_999) run(value);
  });
whole("#number-from", 1, (from) => numbers({ from }, "from"));
whole("#number-first", 0, (first) => numbers({ first }, "first"));

const text = $<HTMLInputElement>("#water-text");
text.addEventListener("input", () => water({ text: text.value, art: null }, "water"));
$("#water-words").replaceChildren(
  ...[t("COPIA"), t("BORRADOR"), t("CONFIDENCIAL"), t("Solo para el trámite de…")].map((word) =>
    el("button", { type: "button", onclick: () => {
      water({ text: word, art: null });
      if (!word.endsWith("…")) return;
      text.value = word.slice(0, -1) + " ";
      water({ text: text.value }, "water");
      text.focus();
    } }, word)),
);
choose("#water-lay", (lay) => water({ lay: lay as Water["lay"] }));
choose("#water-tint", (tint) => water({ tint: tint as Tint }));
$("#water-size").addEventListener("input", (event) => water({ size: Number((event.target as HTMLInputElement).value) }, "size"));
$("#water-alpha").addEventListener("input", (event) => water({ alpha: Number((event.target as HTMLInputElement).value) }, "alpha"));
$<HTMLInputElement>("#water-logo").addEventListener("change", async (event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    const photo = await askPhoto(file);
    const scale = Math.min(1, 1600 / Math.max(photo.width, photo.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(photo.width * scale));
    canvas.height = Math.max(1, Math.round(photo.height * scale));
    canvas.getContext("2d")!.drawImage(photo, 0, 0, canvas.width, canvas.height);
    photo.close();
    const { lay } = app.state.settings.water ?? WATER_START;
    water({ art: keep(canvas, "sign").id, lay: lay === "slant" ? "flat" : lay });
  } catch (error) {
    console.warn(error);
    toast(t("No pudimos abrir esa foto."));
  }
});

export function drawStamps(): void {
  const { form, corner, size, from, first } = app.state.settings.numbers ?? NUMBERS;
  pressed("#number-form", form);
  pressed("#number-corner", corner);
  sizes.set(String(size));
  const fill = (id: string, value: string | number) => {
    const input = $<HTMLInputElement>(id);
    if (document.activeElement !== input && input.value !== String(value)) input.value = String(value);
  };
  fill("#number-from", from);
  fill("#number-first", first);
  const now = app.state.settings.water ?? WATER_START;
  const logo = now.art ? arts.get(now.art) : undefined;
  fill("#water-text", now.art ? "" : now.text);
  pressed("#water-lay", now.lay);
  pressed("#water-tint", now.tint);
  // A picture has its own colours and never leans.
  $("#water-tints").hidden = !!logo;
  $('#water-lay [value="slant"]').hidden = !!logo;
  fill("#water-size", now.size);
  fill("#water-alpha", now.alpha);
  for (const id of ["#water-size", "#water-alpha"]) {
    const range = $<HTMLInputElement>(id);
    range.style.setProperty("--p", `${((Number(range.value) - Number(range.min)) / (Number(range.max) - Number(range.min))) * 100}%`);
  }
}
