import { t } from "../../lib/i18n";
import { readFile, readImage, ReaderError } from "../../lib/qr/reader";
import { toBlob } from "../../lib/qr/export";
import { ACCOUNT_PREVIEW } from "../../lib/site";
import { receive } from "../start";
import { $, el, toast } from "../ui";

const drop = $("#drop");
const show = $("#show");
const found = $("#found");
const actions = $("#actions");
const camera = $<HTMLButtonElement>("#camera");
let stream: MediaStream | null = null;
let turn = 0;
let shown = "";

const parseUrl = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    return null;
  }
};

function tell(title: string, help: string) {
  $("#title").textContent = title;
  $("#help").textContent = help;
}
function reset() {
  turn++;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  camera.textContent = t("Usar la cámara");
  show.replaceChildren();
  actions.replaceChildren();
  found.hidden = true;
  if (shown) URL.revokeObjectURL(shown);
  shown = "";
}

function result(text: string) {
  const site = /^https?:\/\//i.test(text) ? parseUrl(text) : null;
  tell(t("Esto dice"), site ? t("Lleva a {0}. Ábrelo solo si lo conoces.", site.hostname) : t("El código guarda este texto."));
  found.textContent = text;
  found.hidden = false;
  actions.replaceChildren(
    el(
      "button",
      {
        type: "button",
        class: "quiet",
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(text);
            toast(t("Copiado"));
          } catch {
            getSelection()?.selectAllChildren(found);
            toast(t("Quedó seleccionado, cópialo con Ctrl+C"));
          }
        },
      },
      t("Copiar"),
    ),
    ...(site ? [el("a", { class: "new press", href: site.href, target: "_blank", rel: "noopener noreferrer" }, t("Abrir enlace"))] : []),
  );
}

async function open(file: File | Blob | null | undefined) {
  if (!file) return;
  reset();
  const now = turn;
  shown = URL.createObjectURL(file);
  show.append(el("img", { src: shown, alt: t("Imagen elegida") }));
  tell(t("Leyendo…"), "");
  try {
    const text = await readFile(file);
    if (now !== turn) return;
    if (text === null) tell(t("No encontramos un código"), t("Prueba con una imagen más nítida o recortada cerca del código."));
    else result(text);
  } catch (error) {
    console.error(error);
    if (now !== turn) return;
    if (error instanceof ReaderError) tell(t("El lector no cargó"), t("Revisa tu conexión e intenta de nuevo."));
    else tell(t("No pudimos abrir ese archivo"), t("Elige una imagen PNG, JPG o WebP."));
  }
}

camera.addEventListener("click", async () => {
  if (stream) {
    reset();
    tell(t("¿Qué dice este código?"), t("Suelta una imagen, pégala o elige un archivo."));
    return;
  }
  reset();
  const now = turn;
  try {
    const feed = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    if (now !== turn) {
      feed.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = feed;
  } catch {
    tell(t("No hay cámara disponible"), t("Da permiso en el navegador o elige una imagen."));
    return;
  }
  camera.textContent = t("Apagar la cámara");
  const video = el("video", { muted: true, playsInline: true, srcObject: stream });
  show.append(video);
  tell(t("Apunta al código"), t("Se lee solo en cuanto aparece."));
  await video.play();
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");
  while (now === turn && pen) {
    if (video.videoWidth) {
      const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      pen.drawImage(video, 0, 0, canvas.width, canvas.height);
      try {
        const text = await readImage(await toBlob(canvas, "image/png"));
        if (now !== turn) return;
        if (text) {
          reset();
          result(text);
          return;
        }
      } catch (error) {
        console.error(error);
        reset();
        tell(t("El lector no cargó"), t("Revisa tu conexión e intenta de nuevo."));
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
});

$<HTMLInputElement>("#file").addEventListener("change", (event) => {
  const input = event.target as HTMLInputElement;
  void open(input.files?.[0]);
  input.value = "";
});
addEventListener("paste", (event) => {
  const file = [...(event.clipboardData?.files ?? [])].find((item) => item.type.startsWith("image/"));
  if (file) void open(file);
});
addEventListener("dragover", (event) => {
  event.preventDefault();
  drop.classList.add("over");
});
addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) drop.classList.remove("over");
});
addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("over");
  void open(event.dataTransfer?.files[0]);
});
receive(([file]) => void open(file));
addEventListener("pagehide", reset);
if (ACCOUNT_PREVIEW) void import("./account");
