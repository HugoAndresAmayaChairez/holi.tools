import { count, LOCALE, t } from "../../lib/i18n";
import { cutPhoto } from "../../lib/image/cut";
import {
  cover, dpiOf, DOCS, fit, gaps, headOf, measure, onPhoto, PAPERS, pixelsOf, sheet, stampDpi, type Doc, type Head, type Pose,
} from "../../lib/image/documents";
import { encode } from "../../lib/image/encode";
import { underWeight } from "../../lib/image/plan";
import { findPortrait, whyOf, type Portrait } from "../../lib/image/vision";
import { saveFile } from "../../lib/files";
import { $, bindSeg, bindToggle, drawing, el, line, store, toast, work } from "../ui";
import { takeFiles } from "../files";

const KEY = "holi.id-photo";
interface Look {
  ground: string;
  shine: number;
  gray: boolean;
}
const saved = (store.read(KEY) ?? {}) as { doc?: string; paper?: string; width?: number; height?: number };
const side = (value: unknown) => (typeof value === "number" && value >= 10 && value <= 200 ? value : 40);
const docs = DOCS.map((doc) => (doc.id === "own" ? { ...doc, width: side(saved.width), height: side(saved.height) } : doc));
let doc = docs.find((item) => item.id === saved.doc) ?? docs[0];
let paper = PAPERS.find((item) => item.id === saved.paper) ?? PAPERS[0];
let view: "photo" | "sheet" = "photo";
let person: (Portrait & { head: Head | null; cut: ImageBitmap | null; name: string }) | null = null;
let pose: Pose = { x: 0, y: 0, scale: 1, angle: 0 };
let look: Look = { ground: "", shine: 0, gray: false };
let copies = Infinity;
let cuts = true;
let busy = 0;

const cm = (value: number) => (value / 10).toLocaleString(LOCALE, { maximumFractionDigits: 2 });
const sizeOf = (item: Doc) => (item.id === "us" ? t("{0} × {1} pulgadas", 2, 2) : t("{0} × {1} cm", cm(item.width), cm(item.height)));

/* ---------- drawing the photo ---------- */
/** Light and gray are applied to the pixels, because not every browser filters a canvas. */
function tone(pen: CanvasRenderingContext2D, width: number, height: number) {
  if (!look.shine && !look.gray) return;
  const pixels = pen.getImageData(0, 0, width, height);
  const { data } = pixels;
  const power = 2 ** (-look.shine / 45);
  const curve = Uint8ClampedArray.from({ length: 256 }, (_, value) => Math.round(255 * (value / 255) ** power));
  for (let at = 0; at < data.length; at += 4) {
    if (look.gray) data[at] = data[at + 1] = data[at + 2] = data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;
    for (let channel = 0; channel < 3; channel++) data[at + channel] = curve[data[at + channel]];
  }
  pen.putImageData(pixels, 0, 0);
}
function paint(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.clearRect(0, 0, width, height);
  if (!person) return;
  const zoom = width / doc.width / pose.scale;
  pen.save();
  pen.imageSmoothingQuality = "high";
  pen.translate(width / 2, height / 2);
  pen.scale(zoom, zoom);
  pen.rotate(-pose.angle);
  pen.translate(-pose.x, -pose.y);
  pen.drawImage(look.ground && person.cut ? person.cut : person.photo, 0, 0, person.photo.width, person.photo.height);
  pen.restore();
  tone(pen, width, height);
  // The new background goes behind, so light and gray do not change its colour.
  pen.save();
  pen.globalCompositeOperation = "destination-over";
  pen.fillStyle = look.ground || "#fff";
  pen.fillRect(0, 0, width, height);
  pen.restore();
  if (!doc.oval) return;
  pen.save();
  pen.fillStyle = "#fff";
  pen.beginPath();
  pen.rect(0, 0, width, height);
  pen.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
  pen.fill("evenodd");
  pen.restore();
}

const print = $("#print");
const photo = $<HTMLCanvasElement>("#photo");
function drawPhoto() {
  print.style.setProperty("--r", String(doc.width / doc.height));
  const width = Math.min(900, Math.round((print.clientWidth || 400) * Math.min(2, devicePixelRatio || 1)));
  paint(photo, width, Math.round((width * doc.height) / doc.width));
  drawGuides();
}
/** Lines for the top of the hair and the chin: green when the head has the right height. */
function drawGuides() {
  const guides = $("#guides");
  guides.replaceChildren();
  if (doc.oval) guides.append(...drawing("0 0 1 1", `<ellipse cx="50%" cy="50%" rx="50%" ry="50%" fill="none" stroke="#8d889e" stroke-width="1.5" />`).childNodes);
  if (!person?.head) return;
  const { crown, chin, head } = measure(person.head, pose, doc);
  const good = !doc.head || (head >= doc.head[0] && head <= doc.head[1]);
  const colour = good ? "#0f7a3d" : "#b3380a";
  const percent = (value: number) => `${(value / doc.height) * 100}%`;
  const marks = [crown, chin].map((at) => `<line x1="100%" x2="100%" y1="${percent(at)}" y2="${percent(at)}" stroke="${colour}" transform="translate(4 0)" style="stroke-width:3" /><line x1="0" x2="100%" y1="${percent(at)}" y2="${percent(at)}" stroke="${colour}" stroke-dasharray="5 5" opacity="0.75" />`);
  const inner = `${marks.join("")}<g transform="translate(8 4)"><text x="100%" y="${percent((crown + chin) / 2)}">${head.toLocaleString(LOCALE, { maximumFractionDigits: 0 })} mm</text></g>`;
  guides.append(...drawing("0 0 1 1", inner).childNodes);
}

/* ---------- the sheet ---------- */
const planNow = () => sheet(paper, doc, copies);
const mostCopies = () => sheet(paper, doc).spots.length;
const cutLines = (pen: CanvasRenderingContext2D, plan: ReturnType<typeof planNow>, scale: number) => {
  pen.strokeStyle = "#a9a5b5";
  pen.lineWidth = Math.max(1, 0.15 * scale);
  for (const { x, y } of plan.spots) pen.strokeRect(x * scale, y * scale, doc.width * scale, doc.height * scale);
};
function paintSheet(canvas: HTMLCanvasElement, dpi: number) {
  const plan = planNow();
  const scale = dpi / 25.4;
  canvas.width = Math.round(plan.width * scale);
  canvas.height = Math.round(plan.height * scale);
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  const one = document.createElement("canvas");
  paint(one, Math.round(doc.width * scale), Math.round(doc.height * scale));
  for (const { x, y } of plan.spots) pen.drawImage(one, Math.round(x * scale), Math.round(y * scale));
  if (cuts) cutLines(pen, plan, scale);
  return plan;
}

/* ---------- checking ---------- */
type State = "ok" | "bad" | "wait";
/** Reads the photo as it will come out, at a small size. */
function readTone() {
  const width = 120;
  const height = Math.round((width * doc.height) / doc.width);
  const canvas = document.createElement("canvas");
  paint(canvas, width, height);
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  const light = (at: number) => data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;
  const { photo: whole, mask, head } = person!;
  const back: number[] = [];
  const cheeks = [0, 0];
  const seen = [0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const from = onPhoto({ x: ((x + 0.5) / width) * doc.width, y: ((y + 0.5) / height) * doc.height }, pose, doc);
      const u = from.x / whole.width;
      const v = from.y / whole.height;
      if (mask && u >= 0 && v >= 0 && u < 1 && v < 1 && mask.alpha[Math.floor(v * mask.height) * mask.width + Math.floor(u * mask.width)] < 8) back.push(light(at));
      if (head) {
        const tall = Math.hypot(head.chin.x - head.crown.x, head.chin.y - head.crown.y);
        const right = (from.x - head.eyes.x) * Math.cos(head.lean) + (from.y - head.eyes.y) * Math.sin(head.lean);
        const down = (from.y - head.eyes.y) * Math.cos(head.lean) - (from.x - head.eyes.x) * Math.sin(head.lean);
        if (Math.abs(right) > tall * 0.08 && Math.abs(right) < tall * 0.24 && down > tall * 0.06 && down < tall * 0.26) {
          cheeks[right > 0 ? 1 : 0] += light(at);
          seen[right > 0 ? 1 : 0]++;
        }
      }
    }
  }
  const middle = back.reduce((sum, value) => sum + value, 0) / (back.length || 1);
  const spread = Math.sqrt(back.reduce((sum, value) => sum + (value - middle) ** 2, 0) / (back.length || 1));
  const sides = seen[0] && seen[1] ? [cheeks[0] / seen[0], cheeks[1] / seen[1]] : [1, 1];
  return { back: back.length > 60 ? { middle, spread } : null, uneven: Math.max(...sides) / Math.max(1, Math.min(...sides)) };
}
function checksNow(): { state: State; text: string; more?: string }[] {
  if (!person) return [];
  const { faces, head, photo: whole } = person;
  if (!head) return [{ state: "bad", text: t("No encontramos una cara"), more: t("Usa una foto de frente, o acomódala a mano.") }];
  const all: ReturnType<typeof checksNow> = [];
  const main = [...faces].sort((a, b) => b.box.height - a.box.height)[0];
  const others = faces.filter((face) => face !== main && face.box.height > main.box.height * 0.45).length;
  const [left, right] = main.eyes;
  const turn = Math.abs(main.nose.x - (left.x + right.x) / 2) / Math.max(1e-6, Math.abs(right.x - left.x));
  if (others) all.push({ state: "bad", text: t("Hay más de una persona") });
  else all.push(turn > 0.28 ? { state: "bad", text: t("La cara está de lado"), more: t("Mira directo a la cámara.") } : { state: "ok", text: t("Una cara, de frente") });

  const { head: tall, eyes, crown } = measure(head, pose, doc);
  if (person.head!.cropped) all.push({ state: "bad", text: t("El cabello está cortado en la foto original"), more: t("Usa una foto con espacio arriba de la cabeza.") });
  else if (crown < 0.5) all.push({ state: "bad", text: t("La cabeza se sale por arriba") });
  if (doc.head) {
    const good = tall >= doc.head[0] && tall <= doc.head[1];
    all.push({ state: good ? "ok" : "bad", text: t("Cabeza de {0} mm", Math.round(tall)), more: t("Se piden de {0} a {1} mm.", ...doc.head) });
  }
  if (doc.eyes) {
    const good = eyes >= doc.eyes[0] && eyes <= doc.eyes[1];
    all.push({ state: good ? "ok" : "bad", text: t("Ojos a {0} mm del borde de abajo", Math.round(eyes)), more: t("Se piden de {0} a {1} mm.", ...doc.eyes) });
  }
  const { bottom, around } = gaps(whole, pose, doc);
  if (bottom || (around && !look.ground)) {
    all.push({ state: "bad", text: t("Falta foto en los bordes"), more: bottom ? t("Hazla más grande o usa una donde se vean más los hombros.") : t("Hazla más grande o cambia el fondo.") });
  }
  const dpi = Math.round(dpiOf(pose));
  all.push(dpi >= 295 ? { state: "ok", text: t("Buena resolución") } : { state: "bad", text: t("Poca resolución: {0} ppp", dpi), more: t("Para imprimir nítida necesita 300. Acércate más o usa una foto más grande.") });
  const { back, uneven } = readTone();
  all.push(uneven > 1.45 ? { state: "bad", text: t("Hay sombra en un lado de la cara"), more: t("Ponte de frente a una ventana.") } : { state: "ok", text: t("Luz pareja en la cara") });
  if (look.ground) all.push(doc.strict ? { state: "bad", text: t("Fondo cambiado"), more: t("Este documento pide una foto sin cambios digitales.") } : { state: "ok", text: t("Fondo liso") });
  else if (back) {
    const good = back.middle > 175 && back.spread < 22;
    all.push(good ? { state: "ok", text: t("Fondo claro y liso") } : { state: "bad", text: t("El fondo no es claro y liso"), more: doc.strict ? t("Repite la foto frente a una pared blanca.") : t("Elige Blanco en Fondo.") });
  }
  return all;
}
let checking = 0;
function drawChecks() {
  clearTimeout(checking);
  if (!person) return;
  checking = window.setTimeout(() => {
    $("#checks").replaceChildren(
      ...checksNow().map(({ state, text, more }) =>
        el("div", { class: "check", "data-state": state }, line(state === "ok" ? "M7 12.5l3.5 3.5L17 9" : "M12 7v6M12 16.6v.1", 22), el("span", {}, text, more && state !== "ok" ? el("small", {}, more) : null)),
      ),
    );
  }, 90);
}

/* ---------- the page ---------- */
function drawDocs() {
  const list = $("#docs");
  if (!list.children.length) {
    const names = { mx: t("México"), home: "", world: t("Otros países"), own: "" };
    let group = "";
    for (const item of docs) {
      if (item.group !== group && names[item.group]) list.append(el("h3", {}, names[item.group]));
      group = item.group;
      const scale = 40 / 90;
      const width = Math.min(34, item.width * scale + 6);
      const height = Math.min(44, item.height * scale + 6);
      const [x, y] = [(40 - width) / 2, (46 - height) / 2];
      const frame = item.oval ? `<ellipse cx="20" cy="23" rx="${width / 2}" ry="${height / 2}"/>` : `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="3"/>`;
      const icon = drawing("0 0 40 46", `<g fill="none" stroke="currentColor" stroke-width="2">${frame}</g><g fill="currentColor"><circle cx="20" cy="${23 - height * 0.1}" r="${width * 0.17}"/><path d="M${20 - width * 0.3} ${23 + height * 0.34}a${width * 0.3} ${width * 0.3} 0 0 1 ${width * 0.6} 0z"/></g>`, 40);
      icon.setAttribute("height", "46");
      list.append(el("button", { type: "button", class: "doc", value: item.id, onclick: () => choose(item.id) }, icon, el("span", {}, el("b", {}, item.name), el("small", {}))));
    }
  }
  list.querySelectorAll("button").forEach((button) => {
    const item = docs.find(({ id }) => id === button.value)!;
    button.setAttribute("aria-pressed", String(item.id === doc.id));
    $("small", button).textContent = sizeOf(item);
  });
  $("#own-box").hidden = doc.id !== "own";
  $("#doc-note").textContent = doc.note;
}
const range = (id: string, value: number) => {
  const input = $<HTMLInputElement>(`#${id}`);
  const [low, high] = [Number(input.min), Number(input.max)];
  if (document.activeElement !== input) input.value = String(value);
  input.style.setProperty("--p", `${((Number(input.value) - low) / (high - low || 1)) * 100}%`);
};
/** The size slider: 50 is the ideal head, and each end is twice or half of it. */
const ideal = () => (person?.head ? fit(person.head, doc, person.photo) : person ? cover(person.photo, doc) : pose);
function draw() {
  drawDocs();
  const open = !!person;
  $("#start").hidden = open || busy > 0;
  $("#dock").hidden = !open;
  $("#again").style.display = view === "photo" ? "" : "none";
  print.hidden = !open || view !== "photo";
  $("#sheet").hidden = !open || view !== "sheet";
  $<HTMLFieldSetElement>("#tools-box").disabled = !open;
  $("#grounds").querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.value === look.ground)));
  const note = $("#ground-note");
  note.hidden = !doc.strict;
  note.textContent = t("Este documento pide la foto sin cambios digitales. Lo mejor es dejar el original.");
  range("tall", 50 - Math.log2(pose.scale / ideal().scale) * 50);
  range("lean", (pose.angle * 180) / Math.PI);
  $("#lean-value").textContent = `${((pose.angle * 180) / Math.PI).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}°`;
  range("shine", look.shine);
  setGray(look.gray);
  setCuts(cuts);
  const most = mostCopies();
  const input = $<HTMLInputElement>("#copies");
  input.max = String(Math.max(1, most));
  input.disabled = most < 2;
  range("copies", Math.min(copies, most));
  $("#copies-value").textContent = most ? count(Math.min(copies, most), "{0} foto", "{0} fotos") : t("No cabe");
  papers.set(paper.id);
  shows.set(view);
  const main = $<HTMLButtonElement>("#export");
  const other = $<HTMLButtonElement>("#other");
  const wrong = badSize();
  main.disabled = !open || busy > 0 || wrong || (view === "sheet" && !most);
  other.disabled = main.disabled;
  other.hidden = view === "photo" ? !open : false;
  other.textContent = view === "photo" ? t("Ver hoja") : "JPG";
  other.title = view === "photo" ? "" : t("Para el laboratorio de fotos");
  if (!main.dataset.state) $("span", main).textContent = view === "photo" ? t("Descargar foto") : t("Descargar hoja");
  $("#save-note").textContent = !open ? t("Tu foto no se sube: todo pasa en tu equipo.")
    : wrong ? t("Escribe un ancho y un alto de 10 a 200 mm.")
    : view === "sheet" ? t("PDF para imprimir en casa: elige tamaño real o 100 %. JPG para llevar a un laboratorio.") : savedAs();
  if (!open) return;
  if (view === "photo") drawPhoto();
  else if (most) paintSheet($<HTMLCanvasElement>("#sheet"), 150);
  drawChecks();
}
const ownInput = (key: "width" | "height") => $<HTMLInputElement>(`#own-${key}`);
const goodSide = (input: HTMLInputElement) => Number(input.value) >= 10 && Number(input.value) <= 200;
const badSize = () => doc.id === "own" && !(goodSide(ownInput("width")) && goodSide(ownInput("height")));
function savedAs(): string {
  const { width, height, dpi } = pixelsOf(doc, pose);
  return doc.file ? t("JPG de {0} × {1} px y menos de {2} KB, listo para subir.", width, height, doc.file.kb) : t("JPG de {0} × {1} px a {2} ppp.", width, height, dpi);
}
function keep() {
  const own = docs.find((item) => item.id === "own")!;
  store.write(KEY, { doc: doc.id, paper: paper.id, width: own.width, height: own.height });
}
/** Start from the best position for this document. */
function centre() {
  pose = ideal();
  draw();
}
function choose(id: string) {
  const before = doc;
  doc = docs.find((item) => item.id === id) ?? doc;
  if (before.id !== doc.id) {
    copies = Infinity;
    look = { ...look, gray: !!doc.gray, ground: doc.strict ? "" : look.ground || (person?.cut ? "#ffffff" : "") };
  }
  keep();
  centre();
}

const wait = $("#wait");
let turnNow = 0;
async function add(files: File[]) {
  const file = files.find((item) => item.type.startsWith("image/") || /\.(heic|heif)$/i.test(item.name));
  if (!file) return toast(t("Elige una foto"));
  const mine = ++turnNow;
  busy++;
  wait.hidden = false;
  wait.textContent = t("Midiendo tu foto…");
  print.classList.add("busy-photo");
  draw();
  try {
    const found = await findPortrait(file, (part) => {
      if (mine === turnNow) wait.textContent = part < 100 ? t("Preparando la herramienta, solo la primera vez: {0} %", part) : t("Midiendo tu foto…");
    });
    if (mine !== turnNow) return found.photo.close();
    const main = [...found.faces].sort((a, b) => b.box.height - a.box.height)[0];
    person?.photo.close();
    person?.cut?.close();
    person = {
      ...found,
      name: file.name,
      head: main ? headOf(main, found.mask, found.photo) : null,
      cut: found.mask ? cutPhoto(found.photo, found.mask) : null,
    };
    look = { shine: 0, gray: !!doc.gray, ground: person.cut && !doc.strict ? "#ffffff" : "" };
    pose = ideal();
    if (!main) toast(t("No encontramos una cara. Acomoda la foto a mano."));
  } catch (error) {
    const why = whyOf(error);
    toast(why === "net" ? t("No se pudo descargar la herramienta. Revisa tu conexión e intenta de nuevo.") : why === "open" ? t("Este navegador no puede abrir esta foto. Puede estar dañada o ser de un tipo poco común.") : t("No alcanzó la memoria para esta foto. Prueba con un tamaño menor."));
  } finally {
    busy--;
    if (mine === turnNow) {
      wait.hidden = true;
      print.classList.remove("busy-photo");
      draw();
    }
  }
}
takeFiles((files) => void add(files));

const shows = bindSeg("show", (value) => {
  view = value as typeof view;
  draw();
});
const papers = bindSeg("paper", (value) => {
  paper = PAPERS.find((item) => item.id === value) ?? paper;
  copies = Infinity;
  view = "sheet";
  keep();
  draw();
});
const setGray = bindToggle("gray", (on) => {
  look = { ...look, gray: on };
  draw();
});
const setCuts = bindToggle("cuts", (on) => {
  cuts = on;
  view = "sheet";
  draw();
});
$("#copies").addEventListener("input", (event) => {
  copies = Number((event.target as HTMLInputElement).value);
  view = "sheet";
  draw();
});
$("#again").addEventListener("click", centre);
$("#grounds").addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (!button) return;
  if (button.value && !person?.cut) return toast(t("Para cambiar el fondo necesitamos ver una cara en la foto."));
  look = { ...look, ground: button.value };
  draw();
});
/** Change size or lean around the middle of the face, so it stays in place. */
function around(change: Partial<Pick<Pose, "scale" | "angle">>) {
  if (!person) return;
  const anchor = person.head?.eyes ?? { x: pose.x, y: pose.y };
  const next = { ...pose, ...change };
  const cos = Math.cos(next.angle - pose.angle);
  const sin = Math.sin(next.angle - pose.angle);
  const [x, y] = [(pose.x - anchor.x) * (next.scale / pose.scale), (pose.y - anchor.y) * (next.scale / pose.scale)];
  pose = { ...next, x: anchor.x + x * cos - y * sin, y: anchor.y + x * sin + y * cos };
  draw();
}
$("#tall").addEventListener("input", (event) => around({ scale: ideal().scale * 2 ** ((50 - Number((event.target as HTMLInputElement).value)) / 50) }));
$("#lean").addEventListener("input", (event) => around({ angle: (Number((event.target as HTMLInputElement).value) * Math.PI) / 180 }));
$("#shine").addEventListener("input", (event) => {
  look = { ...look, shine: Number((event.target as HTMLInputElement).value) };
  draw();
});
for (const key of ["width", "height"] as const) {
  const input = ownInput(key);
  input.value = String(docs.find((item) => item.id === "own")![key]);
  input.addEventListener("input", () => {
    const good = goodSide(input);
    input.setAttribute("aria-invalid", String(!good));
    if (!good) return draw();
    docs.find((item) => item.id === "own")![key] = Number(input.value);
    choose("own");
  });
}

/* ---------- moving the photo ---------- */
const fingers = new Map<number, { x: number; y: number }>();
const move = (dx: number, dy: number) => {
  const far = pose.scale * (doc.width / photo.clientWidth);
  const [x, y] = [dx * far, dy * far];
  pose = { ...pose, x: pose.x - (x * Math.cos(pose.angle) - y * Math.sin(pose.angle)), y: pose.y - (x * Math.sin(pose.angle) + y * Math.cos(pose.angle)) };
};
photo.addEventListener("pointerdown", (event) => {
  photo.setPointerCapture(event.pointerId);
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
});
photo.addEventListener("pointermove", (event) => {
  const last = fingers.get(event.pointerId);
  if (!last || !person) return;
  const now = { x: event.clientX, y: event.clientY };
  const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
  move((now.x - last.x) / fingers.size, (now.y - last.y) / fingers.size);
  if (other) pose.scale *= Math.hypot(last.x - other.x, last.y - other.y) / Math.max(1, Math.hypot(now.x - other.x, now.y - other.y));
  fingers.set(event.pointerId, now);
  draw();
});
for (const name of ["pointerup", "pointercancel"] as const) photo.addEventListener(name, (event) => fingers.delete(event.pointerId));
photo.addEventListener("wheel", (event) => {
  event.preventDefault();
  around({ scale: pose.scale * 1.0012 ** event.deltaY });
}, { passive: false });
photo.addEventListener("keydown", (event) => {
  const step = photo.clientWidth / 100;
  const way = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
  if (way) {
    move(way[0], way[1]);
    draw();
  } else if (event.key === "+" || event.key === "=") around({ scale: pose.scale / 1.02 });
  else if (event.key === "-") around({ scale: pose.scale * 1.02 });
  else return;
  event.preventDefault();
});
addEventListener("resize", () => person && draw());

/* ---------- saving ---------- */
const pixels = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
const stamped = async (blob: Blob, dpi: number) => new Blob([stampDpi(new Uint8Array(await blob.arrayBuffer()), dpi) as BlobPart], { type: "image/jpeg" });
async function onePhoto(upload: boolean): Promise<Blob> {
  const { width, height, dpi } = pixelsOf(doc, pose);
  const canvas = document.createElement("canvas");
  paint(canvas, width, height);
  const rules = doc.file;
  if (!rules || !upload) return stamped(await encode(pixels(canvas), "jpg", 95), dpi);
  // Quality goes down first, then the size, but never below what the office accepts.
  const sideAt = (scale: number) => Math.max(rules.least, Math.round(width * scale));
  const { made, scale, fits } = await underWeight((rules.kb - 5) * 1000, (quality, scale) => {
    const side = sideAt(scale);
    if (side === width) return encode(pixels(canvas), "jpg", quality);
    const less = document.createElement("canvas");
    less.width = side;
    less.height = Math.round((side * height) / width);
    const pen = less.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(canvas, 0, 0, less.width, less.height);
    return encode(pixels(less), "jpg", quality);
  });
  if (!fits) {
    toast(t("Esta foto no baja de {0} KB, que es lo que pide el trámite. Prueba con otra de fondo más liso.", rules.kb));
    throw new Error("Too heavy");
  }
  const side = sideAt(scale);
  if (side !== width) toast(t("Salió de {0} × {1} px para no pasar de {2} KB.", side, Math.round((side * height) / width), rules.kb));
  return stamped(made, Math.round((dpi * side) / width));
}
const title = () => `${t("foto")}-${doc.id}`;
const main = $<HTMLButtonElement>("#export");
main.addEventListener("click", () => !busy && !badSize() && void work(main, t("Listo"), async () => {
  const name = title();
  if (view === "photo") return saveFile(`${name}.jpg`, await onePhoto(true));
  // All taken now: the person may choose something else while the file is made.
  const plan = planNow();
  const { width: wide, height: tall, name: called } = doc;
  const size = sizeOf(doc);
  const where = paper.id;
  const lines = cuts;
  const jpg = await onePhoto(false);
  const { PDFDocument, rgb } = await import("pdf-lib");
  const point = 72 / 25.4;
  const file = await PDFDocument.create();
  file.setTitle(`${called}, ${size}`);
  file.setCreator("holi.tools");
  const page = file.addPage([plan.width * point, plan.height * point]);
  const one = await file.embedJpg(await jpg.arrayBuffer());
  for (const { x, y } of plan.spots) {
    const box = { x: x * point, y: (plan.height - y - tall) * point, width: wide * point, height: tall * point };
    page.drawImage(one, box);
    if (lines) page.drawRectangle({ ...box, borderWidth: 0.4, borderColor: rgb(0.66, 0.65, 0.71) });
  }
  // Ask the print window not to shrink the page.
  file.catalog.getOrCreateViewerPreferences().setPrintScaling("None" as never);
  await saveFile(`${name}-${where}.pdf`, new Blob([(await file.save()) as BlobPart], { type: "application/pdf" }));
}));
main.addEventListener("settled", draw);
$("#other").addEventListener("click", async () => {
  if (view === "photo") {
    view = "sheet";
    return draw();
  }
  try {
    const canvas = document.createElement("canvas");
    paintSheet(canvas, 300);
    await saveFile(`${title()}-${paper.id}.jpg`, await stamped(await encode(pixels(canvas), "jpg", 95), 300));
  } catch (error) {
    console.error(error);
    toast(t("No se pudo descargar la foto."));
  }
});
draw();
