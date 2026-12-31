import { count, LANG, LOCALE, t } from "../../lib/i18n";
import { saveFile } from "../../lib/files";
import { bytes } from "../../lib/image/plan";
import { leave } from "../../lib/pass";
import { pathOf } from "../../lib/site";
import { fileKind, tasksFor, toolOf } from "../../lib/tasks";
import { ArchiveError, cut, type Item } from "../../lib/zip/ask";
import type { Made } from "../../lib/zip/engine";
import { baseName, group, isArchive, isWrap, safeName, selection, unique, type Entry, type Listing } from "../../lib/zip/plan";
import { takeFiles } from "../files";
import { glyph } from "../tasks";
import { $, el, line, toast } from "../ui";
import { busy, carry, stopped, why, zipper } from "./shared";

interface Archive {
  name: string;
  /** Every part, the first one first. */
  files: File[];
  password: string;
  listing: Listing;
  /** Only what has content, by its place in the list. */
  entries: Map<number, Entry>;
  /** Already taken out. */
  got: Map<number, { whole: Blob; made: Made }>;
  bad: Set<number>;
  /** Folder on screen: "" or "Viaje/Fotos/". */
  folder: string;
  picked: Set<number>;
  seen: number | null;
}
let archives: Archive[] = [];
let now: Archive | null = null;
let sort: { by: "name" | "size" | "date"; down: boolean } = { by: "name", down: false };
let limit = 400;

const find = $<HTMLInputElement>("#find");
const go = $<HTMLButtonElement>("#go");
const alt = $<HTMLButtonElement>("#alt");
type Picker = (options: { mode: "readwrite"; id: string }) => Promise<FileSystemDirectoryHandle>;
const pickFolder = (window as { showDirectoryPicker?: Picker }).showDirectoryPicker?.bind(window);
const sum = (list: Entry[]) => list.reduce((total, { size }) => total + (size ?? 0), 0);
const endOf = (name: string) => /\.([^./]{1,5})$/.exec(name)?.[1].toLowerCase() ?? "";
const lastOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/* ---------- password ---------- */
function askWord(name: string, wrong: boolean): Promise<string | null> {
  const form = $<HTMLFormElement>("#ask");
  const input = $<HTMLInputElement>("#ask-word");
  $("#ask-name").textContent = name;
  $("#ask-wrong").textContent = wrong ? t("Esa contraseña no abre el archivo. Revisa mayúsculas y espacios.") : "";
  input.value = "";
  form.hidden = false;
  input.focus();
  return new Promise((resolve) => {
    const end = (word: string | null) => {
      form.hidden = true;
      form.onsubmit = $("#ask-no").onclick = form.onkeydown = null;
      input.value = "";
      resolve(word);
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (input.value) end(input.value);
    };
    $("#ask-no").onclick = () => end(null);
    form.onkeydown = (event) => {
      if (event.key === "Escape") end(null);
    };
  });
}
/** Try, and ask for the password as many times as it takes. Null when the person gives up. */
async function withWord<T>(name: string, word: string, first: boolean, job: (word: string) => Promise<T>): Promise<{ word: string; result: T } | null> {
  let ask = first;
  let wrong = false;
  for (;;) {
    if (ask) {
      const typed = await askWord(name, wrong);
      if (typed === null) return null;
      word = typed;
    }
    try {
      return { word, result: await job(word) };
    } catch (error) {
      if (!(error instanceof ArchiveError) || error.trouble !== "password") throw error;
      wrong = !!word;
      ask = true;
    }
  }
}

/* ---------- opening ---------- */
async function open(files: File[], name = files[0].name): Promise<void> {
  const done = await withWord(name, "", false, (password) => busy(t("Abriendo {0}…", name), () => zipper.ask({ do: "list", files, password })));
  if (!done) return;
  const { listing } = done.result;
  const [only] = listing.entries;
  if (isWrap(listing) && /\.tar$/i.test(only.path)) {
    // A ".tar.gz" is one archive inside another: nobody wants to open it twice.
    const { whole, files: [tar] } = await busy(t("Abriendo {0}…", name), (tell) =>
      zipper.ask({ do: "extract", files, password: done.word, paths: null, size: null }, (_, wrote) => tell(wrote, null)));
    if (tar) return open([cut(whole, tar, only.path)], name);
  }
  const entries = new Map(listing.entries.filter((entry) => !entry.folder && !entry.link).map((entry) => [entry.id, entry]));
  const made: Archive = { name, files, password: done.word, listing, entries, got: new Map(), bad: new Set(), folder: "", picked: new Set(), seen: null };
  // A lone folder at the top is only one more click.
  const tops = new Set(listing.entries.map(({ path, folder }) => (folder || path.includes("/") ? `${path.split("/")[0]}/` : path)));
  const [top] = tops;
  if (tops.size === 1 && top.endsWith("/")) made.folder = top;
  archives.push(made);
  show(made);
}
async function add(files: File[]) {
  $("#trouble").hidden = true;
  for (const { first, parts } of group(files)) {
    try {
      await open(parts);
    } catch (error) {
      if (stopped(error)) continue;
      console.error(error);
      const words = `${first.name}: ${why(error)}`;
      const plain = !files.some(({ name }) => isArchive(name));
      if (plain) {
        // Someone who brings plain files here most likely wants to put them together.
        const send = async () => {
          await leave(files);
          location.href = pathOf("zip", LANG);
        };
        if (archives.length) toast(t("Eso no es un archivo comprimido."), { name: t("Comprimirlo"), run: () => void send() });
        else complain(t("«{0}» no es un archivo comprimido.", first.name), el("button", { type: "button", class: "quiet", onclick: () => void send() }, t("Comprimirlo en un ZIP")));
        return;
      }
      if (archives.length) toast(words);
      else complain(words);
    }
  }
}
function complain(words: string, action?: HTMLElement) {
  const box = $("#trouble");
  box.replaceChildren(el("p", {}, words), action ?? "");
  box.hidden = false;
}
function show(archive: Archive | null) {
  now = archive;
  find.value = "";
  limit = 400;
  $("#start").hidden = !!archive;
  $("#box").hidden = !archive;
  $("#app").classList.toggle("full", !!archive);
  draw();
}

/* ---------- taking things out ---------- */
/** Take out these entries, except the ones already out. False when the person gives up. */
async function release(archive: Archive, ids: number[], quiet = false): Promise<boolean> {
  const missing = ids.filter((id) => !archive.got.has(id)).map((id) => archive.entries.get(id)!);
  if (missing.length) {
    const all = [...archive.entries.values()];
    // Without sizes there is no telling how much comes out.
    const paths = selection(missing, all);
    const wanted = paths ? all.filter(({ raw }) => paths.includes(raw)) : all;
    const size = wanted.some((entry) => entry.size === null) ? null : sum(wanted);
    const job = (tell?: (done: number, total: number | null) => void) => (password: string) =>
      zipper.ask({ do: "extract", files: archive.files, password, paths, size }, (_, wrote) => tell?.(wrote, size));
    const title = missing.length === 1 ? t("Sacando {0}…", lastOf(missing[0].path)) : t("Sacando {0} archivos…", missing.length);
    const done = await withWord(archive.name, archive.password, !archive.password && missing.some(({ locked }) => locked), (word) =>
      quiet ? job()(word) : busy(title, (tell) => job(tell)(word)));
    if (!done) return false;
    archive.password = done.word;
    const { whole, files, bad } = done.result;
    // They come out in the order of the list, and some names change on the way.
    const inOrder = files.length === wanted.length;
    const byPath = new Map(files.map((made) => [made.path, made]));
    const broken = new Set(bad);
    wanted.forEach((entry, at) => {
      const made = inOrder ? files[at] : byPath.get(entry.path);
      if (made) archive.got.set(entry.id, { whole, made });
      if (!made || broken.has(entry.path)) archive.bad.add(entry.id);
    });
    if (archive.bad.size) drawWarn(archive);
  }
  return true;
}
interface Out {
  entry: Entry;
  file: File;
}
const fileOf = (archive: Archive, id: number): File | null => {
  const got = archive.got.get(id);
  return got ? cut(got.whole, got.made, lastOf(archive.entries.get(id)!.path)) : null;
};
/** The same, as files. */
async function take(archive: Archive, ids: number[], quiet = false): Promise<Out[] | null> {
  if (!(await release(archive, ids, quiet))) return null;
  return ids.flatMap((id) => {
    const file = fileOf(archive, id);
    return file ? [{ entry: archive.entries.get(id)!, file }] : [];
  });
}
async function attempt(job: () => Promise<void>): Promise<void> {
  try {
    await job();
  } catch (error) {
    if (stopped(error)) return;
    console.error(error);
    toast(why(error));
  }
}

/** What the buttons act on: what is picked, or everything. */
const chosen = (archive: Archive): number[] => (archive.picked.size ? [...archive.entries.keys()].filter((id) => archive.picked.has(id)) : [...archive.entries.keys()]);
/** Paths as they will be saved: from the folder on screen when everything is inside it. */
function placed(archive: Archive, ids: number[]): (path: string) => string {
  const { folder, picked, entries } = archive;
  const inside = picked.size && folder && ids.every((id) => entries.get(id)!.path.startsWith(folder));
  return (path) => (inside ? path.slice(folder.length) : path).split("/").map((part) => safeName(part) || "_").join("/");
}
async function hasName(folder: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await folder.getDirectoryHandle(name);
    return true;
  } catch (error) {
    return (error as DOMException).name === "TypeMismatchError";
  }
}
/** Save into a folder of the computer, never over something that is already there. */
async function toFolder(archive: Archive, into: FileSystemDirectoryHandle): Promise<void> {
  const ids = chosen(archive);
  const files = await take(archive, ids);
  if (!files?.length) return;
  const place = placed(archive, ids);
  const paths = files.map(({ entry }) => place(entry.path));
  const empty = archive.picked.size ? [] : archive.listing.entries.filter(({ folder }) => folder).map(({ path }) => place(path));
  const tops = new Set([...paths, ...empty].map((path) => path.split("/")[0]));
  const alone = tops.size === 1;
  const base = alone ? [...tops][0] : safeName(baseName(archive.name)) || t("archivos");
  const lone = alone && paths.length === 1 && !paths[0].includes("/") && !empty.length;
  let name = base;
  for (let copy = 2; await hasName(into, name); copy++) name = lone ? base.replace(/(\.[^.]+)?$/, ` (${copy})$1`) : `${base} (${copy})`;
  const rooted = (path: string) => (alone ? [name, ...path.split("/").slice(1)] : [name, ...path.split("/")]);
  const folders = new Map<string, FileSystemDirectoryHandle>([["", into]]);
  const folderAt = async (parts: string[]): Promise<FileSystemDirectoryHandle> => {
    const key = parts.join("/");
    const known = folders.get(key);
    if (known) return known;
    const made = await (await folderAt(parts.slice(0, -1))).getDirectoryHandle(parts[parts.length - 1], { create: true });
    folders.set(key, made);
    return made;
  };
  const total = files.reduce((all, { file }) => all + file.size, 0);
  const used = new Set<string>();
  let halt = false;
  const stop = () => (halt = true);
  $("#busy-stop").addEventListener("click", stop);
  try {
    await busy(t("Guardando en «{0}»…", into.name), async (tell) => {
      let saved = 0;
      for (const path of empty) await folderAt(rooted(path));
      for (const [at, { file }] of files.entries()) {
        if (halt) throw new DOMException("Stopped", "AbortError");
        const parts = rooted(paths[at]);
        let last = parts.pop()!;
        const folder = await folderAt(parts);
        // Two files with one name, or names that Windows sees as the same.
        for (let copy = 2; used.has([...parts, last].join("/").toLowerCase()); copy++) last = last.replace(/( \(\d+\))?(\.[^.]+)?$/, ` (${copy})$2`);
        used.add([...parts, last].join("/").toLowerCase());
        const writer = await (await folder.getFileHandle(last, { create: true })).createWritable();
        await writer.write(file);
        await writer.close();
        tell((saved += file.size), total);
      }
    });
  } finally {
    $("#busy-stop").removeEventListener("click", stop);
  }
  toast(lone ? t("Listo: «{0}» está en «{1}»", name, into.name) : t(files.length === 1 ? "Listo: {0} archivo en «{1}»" : "Listo: {0} archivos en «{1}»", files.length, `${into.name}/${name}`));
}
async function toDownload(archive: Archive): Promise<void> {
  const ids = chosen(archive);
  if (!(await release(archive, ids))) return;
  const out = ids.filter((id) => archive.got.has(id));
  if (out.length < 2) {
    const [file] = out.map((id) => fileOf(archive, id)!);
    return file && saveFile(file.name, file);
  }
  const place = placed(archive, ids);
  const name = `${safeName(baseName(archive.name)) || t("archivos")}.zip`;
  const paths = unique(out.map((id) => place(archive.entries.get(id)!.path)));
  const wholes = [...new Set(out.map((id) => archive.got.get(id)!.whole))];
  const files = out.map((id, at): Item => {
    const { whole, made } = archive.got.get(id)!;
    return { path: paths[at], cut: made, whole: wholes.indexOf(whole) };
  });
  const total = out.reduce((all, id) => all + archive.got.get(id)!.made.size, 0);
  const { whole, files: [zip] } = await busy(t("Armando el ZIP…"), (tell) =>
    zipper.ask({ do: "pack", name, files, wholes, recipe: { format: "zip", level: "normal", password: "", hide: false, part: 0 } }, (read) => tell(read, total)));
  await saveFile(name, cut(whole, zip, name));
}
const lonely = (archive: Archive) => chosen(archive).length === 1;
go.addEventListener("click", () => void attempt(async () => {
  const archive = now;
  if (!archive) return;
  if (!pickFolder || lonely(archive)) return toDownload(archive);
  let into: FileSystemDirectoryHandle;
  try {
    into = await pickFolder({ mode: "readwrite", id: "holi-zip" });
  } catch (error) {
    // Closing the folder window is an answer too.
    if (stopped(error)) return;
    throw error;
  }
  await toFolder(archive, into);
}));
alt.addEventListener("click", () => void attempt(async () => {
  if (now) await toDownload(now);
}));

/* ---------- drawing ---------- */
const order = new Intl.Collator(LOCALE, { numeric: true, sensitivity: "base" });
const ICONS: Record<string, string> = {
  folder: "M3.500 7a2 2 0 0 1 2-2h4l2 2.500h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9.500h.01",
  video: "M4 6h16v12H4zM10 9.500v5l4.500-2.500z",
  audio: "M9 18V6l10-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z",
  pdf: "M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6",
  archive: "M5 4h14v16H5zM12 4v2M12 8v2M12 12v2M10.500 17h3",
  other: "M6 3h8l4 4v14H6zM14 3v4h4",
};
const iconOf = (name: string, size = 22) => {
  const kind = fileKind({ name, type: "" });
  const icon = line(ICONS[kind] ?? ICONS.other, size);
  icon.setAttribute("class", kind);
  return icon;
};
interface Row {
  name: string;
  /** What to open: a folder, or a file. */
  folder?: string;
  entry?: Entry;
  ids: number[];
  size: number;
  date: number;
}
function rowsOf(archive: Archive): Row[] {
  const asked = plainText(find.value.trim());
  const folders = new Map<string, Row>();
  const rows: Row[] = [];
  const { folder: here } = archive;
  for (const entry of archive.listing.entries) {
    const file = archive.entries.has(entry.id);
    if (asked) {
      if (file && plainText(entry.path).includes(asked)) rows.push({ name: entry.path, entry, ids: [entry.id], size: entry.size ?? 0, date: entry.date ?? 0 });
      continue;
    }
    if (!entry.path.startsWith(here)) continue;
    const rest = entry.path.slice(here.length);
    const cut = rest.indexOf("/");
    if (cut < 0 && !entry.folder) {
      if (file && rest) rows.push({ name: rest, entry, ids: [entry.id], size: entry.size ?? 0, date: entry.date ?? 0 });
      continue;
    }
    const name = cut < 0 ? rest : rest.slice(0, cut);
    if (!name) continue;
    let row = folders.get(name);
    if (!row) folders.set(name, (row = { name, folder: `${here}${name}/`, ids: [], size: 0, date: 0 }));
    if (!file) continue;
    row.ids.push(entry.id);
    row.size += entry.size ?? 0;
    row.date = Math.max(row.date, entry.date ?? 0);
  }
  const compare = (a: Row, b: Row) => (sort.by === "name" ? order.compare(a.name, b.name) : a[sort.by] - b[sort.by] || order.compare(a.name, b.name)) * (sort.down ? -1 : 1);
  return [...[...folders.values()].sort(compare), ...rows.sort(compare)];
}
const plainText = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function drawRow(archive: Archive, row: Row): HTMLElement {
  const picked = row.ids.filter((id) => archive.picked.has(id)).length;
  const box = el("input", { type: "checkbox", checked: !!row.ids.length && picked === row.ids.length, indeterminate: picked > 0 && picked < row.ids.length, disabled: !row.ids.length, "aria-label": t("Elegir {0}", row.name) });
  box.addEventListener("change", () => {
    for (const id of row.ids) if (box.checked) archive.picked.add(id); else archive.picked.delete(id);
    drawChosen();
  });
  const icon = row.folder ? line(ICONS.folder) : iconOf(row.name);
  if (row.folder) icon.setAttribute("class", "folder");
  const small = [row.folder ? count(row.ids.length, "{0} archivo", "{0} archivos") : "", row.entry?.size === null ? "" : bytes(row.size)].filter(Boolean).join(" · ");
  const node = el(
    "div",
    { class: "line", "data-id": row.entry && String(row.entry.id) },
    box,
    el("button", { type: "button", onclick: () => (row.folder ? enter(row.folder) : look(row.entry!.id)) },
      icon,
      el("span", { class: "name" }, el("b", { title: row.name }, row.name), el("small", {}, small)),
      row.entry?.locked && !archive.password && lock(),
    ),
    el("span", { class: "num" }, row.entry?.size === null ? "" : bytes(row.size)),
    el("span", { class: "num" }, row.date ? new Date(row.date).toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric" }) : ""),
  );
  if (row.entry && row.entry.id === archive.seen) node.classList.add("on");
  return node;
}
function lock(): HTMLElement {
  const mark = el("span", { class: "lock", role: "img", "aria-label": t("Con contraseña") });
  mark.append(line("M8 11V8a4 4 0 0 1 8 0v3M6 11h12v8H6z", 16));
  return mark;
}
function enter(folder: string) {
  if (!now) return;
  now.folder = folder;
  find.value = "";
  limit = 400;
  drawRows();
  $("#rows").scrollTop = 0;
  $("#rows").querySelector<HTMLElement>("button")?.focus();
}
let shown: Row[] = [];
function drawRows() {
  const archive = now;
  if (!archive) return;
  shown = rowsOf(archive);
  const parts = archive.folder.split("/").filter(Boolean);
  const crumb = (name: string, folder: string, last: boolean) => el("button", { type: "button", "aria-current": last && "true", onclick: () => enter(folder) }, name);
  $("#crumbs").replaceChildren(
    crumb(archive.name, "", !parts.length),
    ...parts.flatMap((part, at) => [line("M10 7l5 5-5 5", 16), crumb(part, `${parts.slice(0, at + 1).join("/")}/`, at === parts.length - 1)]),
  );
  const nothing = find.value.trim() ? t("Nada con ese nombre.") : t("Esta carpeta está vacía.");
  $("#rows").replaceChildren(
    ...shown.slice(0, limit).map((row) => drawRow(archive, row)),
    shown.length > limit ? el("button", { type: "button", class: "quiet", onclick: () => { limit += 1000; drawRows(); } }, t("Mostrar más ({0})", shown.length - limit)) : "",
    shown.length ? "" : el("p", { class: "note none" }, nothing),
  );
  document.querySelectorAll<HTMLElement>("[data-sort]").forEach((button) => (button.dataset.on = button.dataset.sort === sort.by ? (sort.down ? "down" : "up") : ""));
  drawChosen();
}
/** Checks, buttons and suggestions, without drawing the list again. */
function drawChosen() {
  const archive = now;
  const all = $<HTMLInputElement>("#all");
  if (archive) {
    document.querySelectorAll<HTMLElement>("#rows .line").forEach((node, at) => {
      const { ids } = shown[at];
      const picked = ids.filter((id) => archive.picked.has(id)).length;
      const box = $<HTMLInputElement>("input", node);
      box.checked = !!ids.length && picked === ids.length;
      box.indeterminate = picked > 0 && picked < ids.length;
    });
    const seen = shown.flatMap(({ ids }) => ids);
    const picked = seen.filter((id) => archive.picked.has(id)).length;
    all.checked = !!seen.length && picked === seen.length;
    all.indeterminate = picked > 0 && picked < seen.length;
  }
  const ids = archive ? chosen(archive) : [];
  const some = !!archive?.picked.size;
  const folder = !!pickFolder && ids.length > 1;
  go.disabled = !ids.length;
  $("span", go).textContent = ids.length === 1 ? t("Descargar archivo")
    : folder ? (some ? t("Extraer {0} archivos", ids.length) : t("Extraer todo"))
    : some ? t("Descargar {0} en un ZIP", ids.length) : t("Descargar todo en un ZIP");
  alt.hidden = !folder;
  const size = archive ? sum(ids.map((id) => archive.entries.get(id)!)) : 0;
  $("#picked").textContent = !archive ? "" : some
    ? `${count(ids.length, "{0} archivo elegido", "{0} archivos elegidos")} · ${bytes(size)}`
    : `${count(ids.length, "{0} archivo", "{0} archivos")} · ${bytes(size)}`;
  drawNext();
}
function drawWarn(archive: Archive) {
  const { missing, damaged } = archive.listing;
  const words = missing ? t("Falta la parte «{0}». Ábrelo otra vez con todas las partes juntas.", missing)
    : archive.bad.size ? count(archive.bad.size, "{0} archivo está dañado y puede salir incompleto.", "{0} archivos están dañados y pueden salir incompletos.")
    : damaged ? t("El archivo está incompleto o dañado. Puedes intentar sacar lo que se ve.") : "";
  $("#warn").textContent = words;
  $("#warn").hidden = !words;
}
function draw() {
  $("#shelf").replaceChildren(...archives.map((archive) => {
    const close = el("button", { type: "button", class: "x", "aria-label": t("Cerrar {0}", archive.name), onclick: () => {
      const at = archives.indexOf(archive);
      archives = archives.filter((one) => one !== archive);
      show(now === archive ? archives[Math.min(at, archives.length - 1)] ?? null : now);
    } });
    close.append(line("M7 7l10 10M17 7L7 17", 16));
    return el("div", { class: `tab${archive === now ? " on" : ""}` },
      el("button", { type: "button", "aria-current": archive === now && "true", title: archive.name, onclick: () => show(archive) }, el("em", {}, archive.listing.format || "?"), el("span", {}, archive.name)), close);
  }));
  if (now) {
    drawWarn(now);
    drawRows();
  } else drawChosen();
  drawSeen();
}

/* ---------- one file up close ---------- */
const TEXT = /^(txt|md|csv|tsv|json|xml|html?|css|js|ts|py|java|c|cpp|h|rs|go|php|rb|sh|bat|ps1|sql|ya?ml|toml|ini|cfg|conf|log|srt|vtt|tex|nfo|env)$/;
const AUTO = 25e6;
const urls: string[] = [];
const urlOf = (blob: Blob) => {
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
};
function canSee(name: string): "image" | "video" | "audio" | "text" | null {
  const kind = fileKind({ name, type: "" });
  if (kind === "video" || kind === "audio") return kind;
  if (/^(jpe?g|png|gif|webp|avif|svg|bmp|ico)$/.test(endOf(name))) return "image";
  return TEXT.test(endOf(name)) ? "text" : null;
}
function look(id: number) {
  const archive = now;
  if (!archive) return;
  archive.seen = id;
  document.querySelectorAll<HTMLElement>("#rows .line").forEach((node) => node.classList.toggle("on", node.dataset.id === String(id)));
  drawSeen();
  drawNext();
  if (matchMedia("(max-width: 760px)").matches) $("#side").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
async function picture(file: File, entry: Entry): Promise<HTMLElement | null> {
  const kind = canSee(entry.path);
  if (kind === "text") {
    const start = await file.slice(0, 60_000).arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: file.size <= 60_000 }).decode(start);
    } catch {
      text = new TextDecoder("windows-1252").decode(start);
    }
    return el("pre", { tabIndex: 0 }, text + (file.size > 60_000 ? "\n…" : ""));
  }
  if (!kind) return null;
  const node = kind === "image" ? el("img", { src: urlOf(file), alt: entry.path }) : el(kind, { src: urlOf(file), controls: true, preload: "metadata" });
  node.addEventListener("error", () => node.replaceWith(el("p", { class: "note" }, t("Tu navegador no puede mostrar este archivo, pero sí puedes descargarlo."))));
  return node;
}
let drawing = 0;
function drawSeen() {
  const turn = ++drawing;
  const box = $("#seen");
  urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
  const archive = now;
  const entry = archive && archive.seen !== null ? archive.entries.get(archive.seen) : undefined;
  if (!archive) return box.replaceChildren(el("p", { class: "note" }, t("Aquí verás una vista previa de lo que elijas.")));
  if (!entry) {
    const { entries, listing } = archive;
    const packed = archive.files.reduce((all, file) => all + file.size, 0);
    const size = sum([...entries.values()]);
    return box.replaceChildren(
      el("h2", {}, archive.name),
      el("dl", {},
        ...([[t("Tipo"), listing.format], [t("Archivos"), String(entries.size)], [t("Comprimido"), bytes(packed)], [t("Ya abierto"), size ? bytes(size) : ""]] as const)
          .filter(([, value]) => value).map(([name, value]) => el("div", {}, el("dt", {}, name), el("dd", {}, value)))),
      el("p", { class: "note" }, t("Toca un archivo para verlo antes de sacarlo.")),
    );
  }
  const name = lastOf(entry.path);
  const frame = el("div", { class: "frame" });
  const kind = canSee(name);
  const inner = isArchive(name);
  const pdf = endOf(name) === "pdf";
  const out = (job: (file: File) => void | Promise<void>, quiet = false) => async () => {
    const files = await take(archive, [entry.id], quiet);
    if (files?.[0]) await job(files[0].file);
  };
  const paint = async (file: File) => {
    const seen = await picture(file, entry);
    if (turn === drawing && seen) frame.replaceChildren(seen);
  };
  const button = (words: string, job: () => Promise<void>) => el("button", { type: "button", class: "quiet", onclick: () => void attempt(job) }, words);
  frame.append(iconOf(name, 64));
  box.replaceChildren(
    frame,
    el("div", { class: "facts" }, el("b", {}, name), el("small", {}, [entry.size === null ? "" : bytes(entry.size), entry.date ? new Date(entry.date).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" }) : ""].filter(Boolean).join(" · "))),
    el("div", { class: "two" },
      inner && button(t("Abrir aquí"), out((file) => open([file]))),
      // Only as a PDF: a page from the archive must never run as part of this site.
      pdf && button(t("Ver PDF"), out((file) => void window.open(URL.createObjectURL(new Blob([file], { type: "application/pdf" })), "_blank"))),
      button(t("Descargar"), out((file) => saveFile(name, file))),
    ),
  );
  if (!kind) return;
  const known = fileOf(archive, entry.id);
  if (known) return void paint(known);
  const before = archive.listing.solid ? sum([...archive.entries.values()].filter(({ id }) => id <= entry.id)) : entry.size ?? Infinity;
  if (before <= AUTO && (!entry.locked || archive.password)) {
    frame.classList.add("wait");
    out(paint, true)().catch((error) => {
      if (stopped(error)) return;
      console.error(error);
      if (turn === drawing) frame.replaceChildren(el("p", { class: "note" }, why(error)));
    }).finally(() => frame.classList.remove("wait"));
  } else {
    frame.append(button(t("Ver aquí"), out(paint)));
  }
}

/* ---------- on to another tool ---------- */
function drawNext() {
  const archive = now;
  const ids = !archive ? [] : archive.picked.size ? chosen(archive) : archive.seen !== null ? [archive.seen] : [];
  const tasks = !archive || ids.length > 500 ? [] : tasksFor(ids.map((id) => fileKind({ name: lastOf(archive.entries.get(id)!.path), type: "" }))).filter((task) => task.tool !== "zip").slice(0, 4);
  $("#next").hidden = !tasks.length;
  $("#next-count").textContent = ids.length > 1 ? count(ids.length, "{0} archivo", "{0} archivos") : "";
  $("#next-list").replaceChildren(...tasks.map((task) =>
    el("button", { type: "button", class: "mi", onclick: () => void attempt(async () => {
      const files = archive && (await take(archive, ids));
      if (files?.length) await carry(files.map(({ file }) => file), task, true);
    }) }, glyph(toolOf(task), 32), el("b", {}, t(task.name)))));
}

/* ---------- listening ---------- */
$<HTMLInputElement>("#all").addEventListener("change", ({ target }) => {
  if (!now) return;
  for (const id of shown.flatMap(({ ids }) => ids)) if ((target as HTMLInputElement).checked) now.picked.add(id); else now.picked.delete(id);
  drawChosen();
});
document.querySelectorAll<HTMLButtonElement>("[data-sort]").forEach((button) =>
  button.addEventListener("click", () => {
    const by = button.dataset.sort as typeof sort.by;
    sort = { by, down: sort.by === by ? !sort.down : by !== "name" };
    drawRows();
  }),
);
let typed = 0;
find.addEventListener("input", () => {
  clearTimeout(typed);
  typed = window.setTimeout(() => { limit = 400; drawRows(); }, 120);
});
// One list after another: a second drop waits for the first to open.
let queue = Promise.resolve();
takeFiles((files) => void (queue = queue.then(() => add(files))));
draw();
