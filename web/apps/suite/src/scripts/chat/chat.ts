import { count, LANG, LOCALE, t } from "../../lib/i18n";
import type { Answers, Ask, Options, Plan, Quality, Still, Summary } from "../../lib/chat/chat.worker";
import type { Order } from "../../lib/chat/parse";
import { fileName, saveFile } from "../../lib/files";
import { bytes } from "../../lib/image/plan";
import { takeFiles } from "../files";
import { $, bindSeg, bindToggle, el, toast } from "../ui";

/* ---------- the worker ---------- */
let worker: Worker | null = null;
let last = 0;
const pending = new Map<number, { done(answer: unknown): void; fail(error: Error): void }>();
let progress = (_: number) => {};

function start(): Worker {
  // The worker takes its language from its name, which the bundler wants written out.
  const made = LANG === "en"
    ? new Worker(new URL("../../lib/chat/chat.worker.ts", import.meta.url), { type: "module", name: "en" })
    : new Worker(new URL("../../lib/chat/chat.worker.ts", import.meta.url), { type: "module", name: "es" });
  made.onmessage = async ({ data }) => {
    if ("progress" in data) return progress(data.progress);
    if ("still" in data) {
      const found = await takeStill(data.video);
      made.postMessage({ still: data.still, found }, found ? [found.image] : []);
      return;
    }
    const one = pending.get(data.id);
    pending.delete(data.id);
    if (data.failed) one?.fail(new Error(data.failed));
    else one?.done(data.answer);
  };
  made.onerror = (event) => {
    console.error(event.message);
    made.terminate();
    worker = null;
    pending.forEach(({ fail }) => fail(new Error("Stopped")));
    pending.clear();
  };
  return made;
}
function ask<K extends Ask["kind"]>(question: Extract<Ask, { kind: K }>): Promise<Answers[K]> {
  worker ??= start();
  const id = ++last;
  return new Promise((resolve, reject) => {
    pending.set(id, { done: resolve as (answer: unknown) => void, fail: reject });
    worker!.postMessage({ id, ask: question });
  });
}

/** One picture of a video, near its start. Videos open one at a time, so a long chat does not fill the memory. */
let turn: Promise<unknown> = Promise.resolve();
function takeStill(video: Blob): Promise<Still | null> {
  const next = turn.then(async () => {
    const url = URL.createObjectURL(video);
    const player = el("video", { muted: true, playsInline: true, preload: "auto" });
    try {
      await new Promise<void>((resolve, reject) => {
        const late = setTimeout(() => reject(new Error("Slow video")), 6000);
        player.onloadeddata = () => {
          player.onseeked = () => {
            clearTimeout(late);
            resolve();
          };
          player.currentTime = Math.min(0.5, (player.duration || 0) / 2);
        };
        player.onerror = () => {
          clearTimeout(late);
          reject(new Error("Unreadable video"));
        };
        player.src = url;
      });
      const scale = Math.min(1, 720 / Math.max(player.videoWidth, player.videoHeight));
      const image = await createImageBitmap(player, {
        resizeWidth: Math.max(1, Math.round(player.videoWidth * scale)),
        resizeHeight: Math.max(1, Math.round(player.videoHeight * scale)),
      });
      return { image, seconds: Number.isFinite(player.duration) ? player.duration : 0 };
    } catch (error) {
      console.warn(error);
      return null;
    } finally {
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(url);
    }
  });
  turn = next;
  return next;
}

/* ---------- state ---------- */
const DAY = 86_400_000;
let chat: Summary | null = null;
let book: Plan | null = null;
let quality: Quality = "good";
let building = false;
const options: Options = { me: "", from: 0, to: 0, pictures: true, notices: true, paper: /^(en-US|en-CA|es-MX|es-CO|es-CL|es-US|fr-CA)$/i.test(navigator.language) ? "letter" : "a4", size: 10, theme: "green" };
const from = $<HTMLInputElement>("#from");
const to = $<HTMLInputElement>("#to");
const button = $<HTMLButtonElement>("#export");
const caption = $("span", button);
const box = $("#pages");
const number = new Intl.NumberFormat(LOCALE);
const many = (amount: number, one: Parameters<typeof t>[0], more: Parameters<typeof t>[0]) => t(amount === 1 ? one : more, number.format(amount));
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);

/* ---------- opening ---------- */
let opening = false;
async function open(files: File[]) {
  if (opening || building) return;
  opening = true;
  $("#app").classList.add("busy");
  $("#invite").textContent = t("Abriendo el chat…");
  try {
    const found = await ask({ kind: "open", files });
    // From here on nothing of the previous chat can be seen or downloaded.
    clearPages();
    chat = found;
    options.me = found.me;
    order.set(found.order);
    drawChat();
    setPeriod("all");
    await replan(true);
  } catch (error) {
    console.error(error);
    const why = error instanceof Error ? error.message : "";
    toast(why === "many-chats" ? t("Abre un chat a la vez: cada uno va en su propio PDF.") : /^no-/.test(why) ? t("Ese archivo no trae un chat de WhatsApp. Busca el ZIP o el TXT que se llama como la persona o el grupo.") : t("No pudimos abrir el ZIP. Puede estar incompleto: expórtalo de nuevo desde WhatsApp."));
  } finally {
    opening = false;
    $("#app").classList.remove("busy");
    $("#invite").textContent = t("Tu chat, listo para guardar");
  }
}

const COLORS = ["#0f7a3d", "#a5310b", "#4b3fd0", "#0b63b5", "#a0246a", "#6b5200", "#00707a", "#7a3fb0"];
function drawChat() {
  if (!chat) return;
  const { counts, missing } = chat;
  $("#title").textContent = chat.title || (chat.group ? t("Chat de grupo") : chat.people.map(({ name }) => name).join(", "));
  const short = new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  const sounds = (counts.voice ?? 0) + (counts.audio ?? 0);
  const rows = [
    many(chat.total, "{0} mensaje", "{0} mensajes"),
    `${short.format(chat.first)} – ${short.format(chat.last)}`,
    [
      counts.photo && many(counts.photo, "{0} foto", "{0} fotos"),
      counts.sticker && many(counts.sticker, "{0} sticker", "{0} stickers"),
      counts.video && many(counts.video, "{0} video", "{0} videos"),
      sounds && many(sounds, "{0} audio", "{0} audios"),
    ].filter(Boolean).join(", "),
  ].filter(Boolean);
  $("#facts").replaceChildren(
    ...rows.map((words) => el("li", {}, words)),
    ...(missing ? [el("li", { class: "hot" }, many(missing, "{0} archivo no viene en la exportación", "{0} archivos no vienen en la exportación"))] : []),
  );
  $("#people").replaceChildren(
    ...chat.people.map(({ name, count: sum }, at) =>
      el("button", { type: "button", class: "one", "aria-pressed": String(name === options.me), onclick: () => {
        options.me = options.me === name ? "" : name;
        document.querySelectorAll<HTMLElement>(".one").forEach((one, n) => one.setAttribute("aria-pressed", String(chat!.people[n].name === options.me)));
        void replan();
      } },
        el("i", { style: `background:${COLORS[at % COLORS.length]}` }, [...name.replace(/^[^\p{L}\p{N}]+/u, "")][0]?.toUpperCase() ?? "?"),
        el("b", {}, name), el("small", {}, number.format(sum))),
    ),
  );
  $("#about").hidden = $("#who").hidden = false;
  $("#how").hidden = true;
  $("#start").hidden = true;
  $("#order-box").hidden = !chat.unsure;
  $<HTMLFieldSetElement>("#options").disabled = false;
}

/* ---------- options ---------- */
function setPeriod(value: string) {
  if (!chat) return;
  const [first, end] = [iso(chat.first), iso(chat.last)];
  const back = new Date(chat.last);
  if (value === "month") back.setUTCMonth(back.getUTCMonth() - 1);
  if (value === "year") back.setUTCFullYear(back.getUTCFullYear() - 1);
  period.set(value);
  for (const input of [from, to]) Object.assign(input, { min: first, max: end });
  from.value = value === "all" || iso(back.getTime()) < first ? first : iso(back.getTime());
  to.value = end;
}
const period = bindSeg("period", (value) => { setPeriod(value); void replan(); });
for (const input of [from, to]) input.addEventListener("change", () => { period.set(""); void replan(); });
const order = bindSeg("order", async (value) => {
  round++;
  book = null;
  rest();
  chat = await ask({ kind: "order", order: value as Order });
  drawChat();
  setPeriod("all");
  void replan();
});
bindToggle("pictures", (on) => { options.pictures = on; void replan(); });
bindToggle("notices", (on) => { options.notices = on; void replan(); });
bindSeg("paper", (value) => { options.paper = value as Options["paper"]; void replan(); }).set(options.paper);
bindSeg("size", (value) => { options.size = Number(value); void replan(); });
bindSeg("quality", (value) => { quality = value as Quality; });
bindSeg("looks", (value) => { options.theme = value; void replan(); });
bindSeg("phone", (value) => document.querySelectorAll<HTMLElement>("[data-phone]").forEach((list) => { list.hidden = list.dataset.phone !== value; }));

/* ---------- pages ---------- */
let round = 0;
const sheets = new Map<Element, number>();
const near = new Set<Element>();
const watcher = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) {
      near.add(target);
      void drawNear();
    } else {
      near.delete(target);
      // Only the pages close to the window keep their picture.
      target.replaceChildren();
      delete (target as HTMLElement).dataset.round;
    }
  }
}, { root: box, rootMargin: "900px 0px" });

let drawing = false;
/** One page at a time, and only those still close: a quick scroll does not leave a queue behind. */
async function drawNear() {
  if (drawing || !book) return;
  drawing = true;
  try {
    for (;;) {
      const middle = box.scrollTop + box.clientHeight / 2;
      const far = (sheet: Element) => Math.abs((sheet as HTMLElement).offsetTop + (sheet as HTMLElement).offsetHeight / 2 - middle);
      const [next] = [...near].filter((sheet) => (sheet as HTMLElement).dataset.round !== String(round)).sort((a, b) => far(a) - far(b));
      if (!next || !book) return;
      await drawSheet(next);
    }
  } finally {
    drawing = false;
  }
}
async function drawSheet(sheet: Element) {
  const now = String(round);
  const target = sheet as HTMLElement;
  target.dataset.round = now;
  const width = Math.min(1600, Math.round(target.clientWidth * Math.min(2, devicePixelRatio || 1)));
  try {
    const image = await ask({ kind: "page", number: sheets.get(sheet)!, width });
    if (!image) return;
    if (target.dataset.round !== now || !near.has(sheet)) return image.close();
    const canvas = el("canvas", { width: image.width, height: image.height });
    canvas.getContext("bitmaprenderer")!.transferFromImageBitmap(image);
    target.replaceChildren(canvas);
  } catch (error) {
    console.error(error);
  }
}

function clearPages() {
  round++;
  book = null;
  drawPages(true);
}
async function replan(fresh = false) {
  if (!chat) return;
  const mine = ++round;
  // Until the new pages are ready there is nothing to download.
  book = null;
  rest();
  const start = Date.parse(from.value || iso(chat.first));
  const end = Date.parse(to.value || iso(chat.last));
  options.from = Math.min(start, end);
  options.to = Math.max(start, end) + DAY - 1;
  try {
    const plan = await ask({ kind: "plan", options: { ...options } });
    if (mine !== round) return;
    book = plan;
    drawPages(fresh);
  } catch (error) {
    console.error(error);
    if (mine !== round) return;
    clearPages();
    toast(t("No se pudo, intenta de nuevo"));
  }
}
function drawPages(fresh: boolean) {
  const pages = book?.messages ? book.pages : 0;
  const now = box.children.length;
  for (let at = now; at < pages; at++) {
    const sheet = el("div", { class: "sheet", role: "img", "aria-label": t("Página {0}", at + 1) });
    sheets.set(sheet, at + 1);
    box.append(sheet);
    watcher.observe(sheet);
  }
  while (box.children.length > pages) {
    const sheet = box.lastElementChild!;
    watcher.unobserve(sheet);
    near.delete(sheet);
    sheets.delete(sheet);
    sheet.remove();
  }
  for (const sheet of box.children) (sheet as HTMLElement).style.aspectRatio = `${book!.width} / ${book!.height}`;
  box.hidden = !pages;
  $("#none").hidden = !book || pages > 0;
  if (fresh) box.scrollTop = 0;
  void drawNear();
  where();
  rest();
}
function where() {
  const badge = $("#where");
  badge.hidden = !book?.messages;
  if (!book?.messages) return;
  const sheet = box.firstElementChild as HTMLElement | null;
  const step = (sheet?.offsetHeight ?? 1) + parseFloat(getComputedStyle(box).rowGap || "0");
  const at = Math.min(book.pages, 1 + Math.floor((box.scrollTop + box.clientHeight / 2) / step));
  badge.textContent = t("Página {0} de {1}", number.format(at), number.format(book.pages));
}
box.addEventListener("scroll", where, { passive: true });

/* ---------- download ---------- */
function rest() {
  if (building || button.dataset.state) return;
  button.disabled = !book?.messages;
  caption.textContent = t("Descargar PDF");
}
async function build() {
  if (!chat || !book || building) return;
  building = true;
  button.dataset.state = "run";
  button.dataset.progress = "";
  button.style.setProperty("--done", "0");
  caption.textContent = t("Preparando…");
  $("#stop").hidden = false;
  progress = (done) => {
    button.style.setProperty("--done", String(done));
    caption.textContent = t("{0} % listo", Math.floor(done * 100));
  };
  try {
    const file = await ask({ kind: "build", quality });
    delete button.dataset.progress;
    if (file) {
      await saveFile(`${fileName(`WhatsApp ${$("#title").textContent}`, t("chat-whatsapp"))}.pdf`, file);
      button.dataset.state = "ok";
      caption.textContent = t("PDF de {0}", bytes(file.size));
    } else {
      delete button.dataset.state;
      toast(t("Detenido"));
    }
  } catch (error) {
    console.error(error);
    delete button.dataset.progress;
    button.dataset.state = "bad";
    caption.textContent = t("No se pudo, intenta de nuevo");
  }
  progress = () => {};
  $("#stop").hidden = true;
  building = false;
  if (!button.dataset.state) return rest();
  setTimeout(() => {
    delete button.dataset.state;
    rest();
  }, 2600);
}
button.addEventListener("click", () => void build());
$("#stop").addEventListener("click", () => void ask({ kind: "stop" }));

takeFiles((files) => void open(files));
