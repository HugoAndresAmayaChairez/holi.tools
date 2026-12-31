import { $ } from "../ui";

/** The tiles of designs. */
export function bindTiles(id: string, pick: (value: string) => void): (value: string) => void {
  const buttons = [...$(`#${id}`).querySelectorAll<HTMLButtonElement>("button")];
  const set = (value: string) => buttons.forEach((button) => button.setAttribute("aria-pressed", String(button.value === value)));
  buttons.forEach((button) => button.addEventListener("click", () => { set(button.value); pick(button.value); }));
  return set;
}
/** Ready colors and one of your own. */
export function bindColors(pick: (color: string, key: string) => void): (color: string) => void {
  const box = $("#colors");
  const buttons = [...box.querySelectorAll<HTMLButtonElement>("button")];
  const own = $<HTMLInputElement>("input", box);
  const set = (color: string) => {
    let known = false;
    for (const button of buttons) {
      const on = button.value === color;
      known ||= on;
      button.setAttribute("aria-pressed", String(on));
    }
    own.parentElement!.dataset.on = String(!known);
    own.value = color;
  };
  buttons.forEach((button) => button.addEventListener("click", () => { set(button.value); pick(button.value, ""); }));
  own.addEventListener("input", () => { set(own.value); pick(own.value, "color"); });
  return set;
}
export function bindRange(id: string, show: (value: number) => string, pick: (value: number) => void): (value: number) => void {
  const input = $<HTMLInputElement>(`#${id}`);
  const set = (value: number) => {
    input.value = String(value);
    input.style.setProperty("--p", `${((value - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100}%`);
    $(`#${id}-v`).textContent = show(value);
  };
  input.addEventListener("input", () => { set(Number(input.value)); pick(Number(input.value)); });
  return set;
}
/** A picture small enough to keep, upright and without its hidden data. */
export async function shrink(file: Blob, most: number, type: "image/jpeg" | "image/png"): Promise<Blob> {
  const { openPhoto } = await import("../../lib/image/open");
  const photo = await openPhoto(file);
  const scale = Math.min(1, most / Math.max(photo.width, photo.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(photo.width * scale));
  canvas.height = Math.max(1, Math.round(photo.height * scale));
  const pen = canvas.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(photo, 0, 0, canvas.width, canvas.height);
  photo.close();
  return toBlob(canvas, type);
}
export const toBlob = (canvas: HTMLCanvasElement, type: string): Promise<Blob> =>
  new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Picture"))), type, 0.9));
