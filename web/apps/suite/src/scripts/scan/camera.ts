import { t } from "../../lib/i18n";
import { Helper } from "../../lib/scan/ask";
import type { Point, Quad } from "../../lib/scan/geometry";
import { $, toast } from "../ui";

const box = $<HTMLDialogElement>("#camera");
const video = $<HTMLVideoElement>("#video");
const aim = $<SVGSVGElement>("#aim");
const shape = $<SVGPolygonElement>("#aim polygon");
const hint = $("#hint");
const auto = $<HTMLButtonElement>("#auto");
const torch = $<HTMLButtonElement>("#torch");
const done = $<HTMLButtonElement>("#camera-done");

const helper = new Helper();
let stream: MediaStream | null = null;
let turn = 0;
let taken = 0;
/** The sheet in view and the last one taken, followed while it stays in view. */
let current: Quad | null = null;
let last: Quad | null = null;
/** A photo taken by hand before the outline appeared counts for the outline that comes right after. */
let blind = 0;
let give: (file: File) => void = () => {};

/** The largest distance between matching corners, as a part of the photo. */
const moved = (a: Quad, b: Quad) => Math.max(...a.map((point, at) => Math.hypot(point.x - b[at].x, point.y - b[at].y)));

function draw(quad: Quad | null) {
  aim.classList.toggle("on", !!quad);
  if (!quad) return;
  // The video is fitted inside the screen; find where it really is.
  const { clientWidth: width, clientHeight: height } = video;
  const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
  const wide = video.videoWidth * scale;
  const tall = video.videoHeight * scale;
  const at = ({ x, y }: Point) => `${(width - wide) / 2 + x * wide},${(height - tall) / 2 + y * tall}`;
  shape.setAttribute("points", quad.map(at).join(" "));
}

async function shoot() {
  if (!video.videoWidth) return;
  last = current;
  blind = current ? 0 : performance.now();
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  const flash = $("#flash");
  flash.classList.remove("on");
  void flash.offsetWidth;
  flash.classList.add("on");
  navigator.vibrate?.(30);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
  if (!blob) return;
  taken++;
  done.textContent = t("Listo ({0})", taken);
  give(new File([blob], "", { type: "image/jpeg" }));
}

async function watch(now: number) {
  let steady: { quad: Quad; since: number } | null = null;
  let lost = 0;
  current = last = null;
  blind = 0;
  while (now === turn) {
    await new Promise((resolve) => setTimeout(resolve, 110));
    if (now !== turn || video.readyState < 2) continue;
    try {
      const scale = 320 / Math.max(video.videoWidth, video.videoHeight);
      const frame = await createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * scale), resizeHeight: Math.round(video.videoHeight * scale) });
      const found = await helper.ask<"watch">({ kind: "watch", frame }, [frame]);
      if (now !== turn) return;
      const quad = found && found.sure > 0.75 ? found.quad : null;
      draw(quad);
      if (!quad) {
        steady = null;
        // One blurry frame is not a new sheet.
        if (++lost > 4) current = last = null;
        hint.hidden = false;
        aim.classList.remove("hold");
        hint.textContent = t("Apunta a la hoja completa");
        continue;
      }
      lost = 0;
      const time = performance.now();
      if (!steady || moved(steady.quad, quad) > 0.025) steady = { quad, since: time };
      if (blind && time - blind < 2500) last = quad;
      blind = 0;
      // The same sheet is not taken twice. A shaky hand moves it little by little; a new sheet leaves or jumps.
      const fresh = !last || moved(last, quad) > 0.09;
      if (!fresh) last = quad;
      current = quad;
      const on = auto.getAttribute("aria-pressed") === "true";
      aim.classList.toggle("hold", on && fresh);
      hint.textContent = !fresh ? t("Lista. Pasa a la siguiente") : on ? t("No te muevas…") : "";
      hint.hidden = !hint.textContent;
      if (on && fresh && time - steady.since > 1100) await shoot();
    } catch (error) {
      if (now !== turn) return;
      console.error(error);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

function close() {
  turn++;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  helper.stop();
  if (box.open) box.close();
}

/** Open the camera and hand over a photo each time a sheet is taken. */
export async function openCamera(take: (file: File) => void): Promise<void> {
  if (box.open) return;
  give = take;
  taken = 0;
  const now = ++turn;
  done.textContent = t("Cerrar");
  hint.hidden = false;
  hint.textContent = t("Apunta a la hoja completa");
  draw(null);
  try {
    const feed = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
    if (now !== turn) return feed.getTracks().forEach((track) => track.stop());
    stream = feed;
  } catch {
    toast(t("No pudimos usar la cámara. Da permiso en el navegador o elige una foto."));
    return;
  }
  const [track] = stream.getVideoTracks();
  track.addEventListener("ended", close);
  torch.hidden = !(track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch;
  torch.setAttribute("aria-pressed", "false");
  video.srcObject = stream;
  box.showModal();
  await video.play().catch(console.error);
  void watch(now);
}

$("#shutter").addEventListener("click", () => void shoot());
auto.addEventListener("click", () => auto.setAttribute("aria-pressed", String(auto.getAttribute("aria-pressed") !== "true")));
torch.addEventListener("click", async () => {
  const on = torch.getAttribute("aria-pressed") !== "true";
  try {
    await stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    torch.setAttribute("aria-pressed", String(on));
  } catch (error) {
    console.error(error);
  }
});
done.addEventListener("click", close);
box.addEventListener("close", close);
addEventListener("pagehide", close);
