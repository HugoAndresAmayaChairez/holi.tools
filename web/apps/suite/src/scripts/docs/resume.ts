import { FONTS, KIND, cook, copyOf, isBlank, newEntry, newResume, newSection, readResume, review, TITLES, type Entry, type Hint, type Key, type Paper, type Resume, type Section } from "../../lib/docs/resume";
import { sample } from "../../lib/docs/sample";
import { shaped } from "../../lib/docs/store";
import { LANG, t, type Text } from "../../lib/i18n";
import { $, bindSeg, bindToggle, el, line, toast } from "../ui";
import { Desk } from "./desk";
import { field, grip, icon, ICONS, moveIn, select } from "./fields";
import { bindColors, bindRange, bindTiles, shrink, toBlob } from "./look";

const letter: Paper = /-(US|CA|MX|CO|CL|VE|PR|GT|CR|PA|DO)$/i.test(navigator.language) || (LANG === "es" && !/-/.test(navigator.language)) ? "us-letter" : "a4";
const FORM = $("#form");
/** The name of a section in the language of the page, not of the résumé. */
const NAMES: Record<Key, Text> = { profile: "Perfil", work: "Experiencia", study: "Educación", skills: "Habilidades", languages: "Idiomas", courses: "Cursos y certificados", projects: "Proyectos", volunteer: "Voluntariado", own: "Otra sección" };
const FIELDS: Record<"entries" | "languages", Partial<Record<Key, [title: Text, org: Text, text: Text]>>> = {
  entries: {
    work: ["Puesto", "Empresa", "Qué lograste"],
    study: ["Carrera o grado", "Escuela", "Detalles"],
    courses: ["Curso o certificado", "Quién lo dio", "Detalles"],
    projects: ["Proyecto", "Para quién", "Qué hiciste"],
    volunteer: ["Qué hacías", "Organización", "Detalles"],
    own: ["Título", "Lugar u organización", "Detalles"],
  },
  languages: {},
};
const ADD: Partial<Record<Key, Text>> = { work: "Agregar trabajo", study: "Agregar estudio", languages: "Agregar idioma", courses: "Agregar curso", projects: "Agregar proyecto" };
/** Which cards and entries are open; not part of the résumé. */
const open = new Set<string>(["person"]);

/* ---------- the photo ---------- */
/** The square that the designs print, made again only when something about it changes. */
let cut: { from: Blob; key: string; blob: Blob } | null = null;
async function photoOf(photo: NonNullable<Resume["photo"]>): Promise<Blob> {
  const key = [photo.x, photo.y, photo.zoom].join();
  if (cut?.from === photo.picture && cut.key === key) return cut.blob;
  const image = await createImageBitmap(photo.picture);
  const side = Math.min(image.width, image.height) / photo.zoom;
  const size = Math.min(900, Math.round(side));
  const canvas = el("canvas", { width: size, height: size });
  const pen = canvas.getContext("2d")!;
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, size, size);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(image, (image.width - side) * photo.x, (image.height - side) * photo.y, side, side, 0, 0, size, size);
  image.close();
  const blob = await toBlob(canvas, "image/jpeg");
  cut = { from: photo.picture, key, blob };
  return blob;
}

const desk = new Desk<Resume>({
  shelf: "resumes",
  mine: () => true,
  fresh: (before) => {
    // Someone's second résumé starts with their own details and look.
    const made = newResume(before?.lang ?? LANG, before?.look.paper ?? letter, before?.look);
    return before ? { ...made, person: { ...before.person }, photo: before.photo } : made;
  },
  copy: (value) => copyOf(value, t("{0} (copia)", nameOf(value))),
  isBlank,
  example: (value) => ({ ...structuredClone(value), ...sample(value.lang) }),
  nameOf: (value) => nameOf(value),
  file: ({ person, lang }) => [{ es: "Curriculum", en: "Resume", pt: "Curriculo", fr: "CV", de: "Lebenslauf", it: "Curriculum" }[lang], person.name].filter((part) => part.trim()).join(" "),
  job: async (value, preview) => ({
    design: value.look.design,
    fonts: FONTS[value.look.design],
    data: cook(value, preview),
    pictures: value.look.photo && value.photo ? [{ name: "photo.jpg", blob: await photoOf(value.photo) }] : [],
    fit: value.look.fit,
  }),
  read: (found) => readResume(found, shaped),
  show,
  drawn: (value, pages) => drawReview(value, pages),
  picture: (file) => void addPhoto(file),
  words: { new: "Nuevo currículum", all: "Mis currículums", gone: "Currículum borrado" },
});
function nameOf({ label, person }: Resume): string {
  return label.trim() || [person.name, person.role].map((part) => part.trim()).filter(Boolean).join(", ");
}
const { changed, rebuilt } = desk;

/* ---------- the form ---------- */
function card(id: string, title: string, body: Node[], extra: { at?: string; tools?: Node[] } = {}): HTMLDetailsElement {
  const made = el("details", { class: "card", open: open.has(id), "data-at": extra.at, ontoggle: () => (made.open ? open.add(id) : open.delete(id)) },
    el("summary", {}, line(ICONS.turn, 18), el("b", {}, title), ...(extra.tools ?? [])),
    el("div", { class: "card-in" }, ...body));
  // The buttons of the title do their own work without opening the card.
  $("summary", made).addEventListener("click", (event) => {
    if ((event.target as Element).closest("button")) event.preventDefault();
  });
  return made;
}

function show(resume: Resume): void {
  const scroll = FORM.closest(".panel")!.scrollTop;
  const active = document.activeElement?.closest<HTMLElement>("[data-key]")?.dataset.key;
  FORM.replaceChildren(personCard(resume), ...resume.sections.map((section, at) => sectionCard(resume, section, at)), adder(resume));
  FORM.closest(".panel")!.scrollTop = scroll;
  if (active) FORM.querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"] .grip`)?.focus({ preventScroll: true });
  const { look } = resume;
  tiles(look.design);
  colors(look.color);
  paper.set(look.paper);
  fit(look.fit);
  size(look.size);
  gap(look.gap);
  language.value = resume.lang;
  follow(resume);
}
/** What depends on a choice in the look. */
function follow({ look }: Resume): void {
  $("#gap-box").hidden = look.fit;
  $("#two-columns").hidden = look.design !== "columna";
}

function personCard(resume: Resume): HTMLElement {
  const { person } = resume;
  return card("person", t("Datos y contacto"), [
    photoBox(resume),
    el("div", { class: "pair" },
      field("Nombre completo", person, "name", changed, { at: "name", complete: "name", wide: true }),
      field("Puesto o profesión", person, "role", changed, { at: "role", wide: true, hint: "Coordinadora de operaciones" }),
      field("Correo", person, "email", changed, { at: "email", type: "email", complete: "email" }),
      field("Teléfono", person, "phone", changed, { at: "phone", type: "tel", complete: "tel" }),
      field("Ciudad", person, "place", changed, { at: "place", hint: "Guadalajara, Jalisco" }),
      field("LinkedIn o sitio web", person, "links", changed, { at: "links", hint: "linkedin.com/in/…" }),
    ),
    el("p", { class: "note" }, t("No hace falta poner edad, estado civil ni dirección completa.")),
  ]);
}

function photoBox(resume: Resume): HTMLElement {
  const { photo, look } = resume;
  const input = () => el("input", { type: "file", accept: "image/*,.heic,.heif", "aria-label": t(photo ? "Cambiar foto" : "Agregar foto"), onchange: (event: Event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) void addPhoto(file);
  } });
  if (!photo) return el("div", { class: "photo", "data-at": "photo" }, el("label", { class: "quiet" }, t("Agregar foto"), input()), el("p", { class: "note" }, t("Es opcional, y muchas empresas prefieren que no la pongas.")));
  const view = el("canvas", { width: 176, height: 176, tabIndex: 0, role: "img", "aria-label": t("Tu foto. Arrástrala o usa las flechas para acomodarla.") });
  let image: ImageBitmap | null = null;
  const paint = () => {
    if (!image) return;
    const side = Math.min(image.width, image.height) / photo.zoom;
    view.getContext("2d")!.drawImage(image, (image.width - side) * photo.x, (image.height - side) * photo.y, side, side, 0, 0, 176, 176);
  };
  void createImageBitmap(photo.picture).then((made) => { image = made; paint(); }, console.warn);
  const push = (x: number, y: number) => {
    if (!image) return;
    const side = Math.min(image.width, image.height) / photo.zoom;
    const go = (now: number, by: number, room: number) => (room > 1 ? Math.min(1, Math.max(0, now - (by * side) / room)) : 0.5);
    photo.x = go(photo.x, x, image.width - side);
    photo.y = go(photo.y, y, image.height - side);
    paint();
    changed("photo");
  };
  view.addEventListener("pointerdown", (event) => {
    view.setPointerCapture(event.pointerId);
    let { clientX: x, clientY: y } = event;
    const box = view.getBoundingClientRect().width;
    const drag = (next: PointerEvent) => {
      push((next.clientX - x) / box, (next.clientY - y) / box);
      ({ clientX: x, clientY: y } = next);
    };
    view.addEventListener("pointermove", drag);
    view.addEventListener("lostpointercapture", () => view.removeEventListener("pointermove", drag), { once: true });
  });
  view.addEventListener("keydown", (event) => {
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!way) return;
    event.preventDefault();
    push(way[0] * 0.03, way[1] * 0.03);
  });
  const zoom = el("input", { type: "range", min: "1", max: "3", step: "0.05", "aria-label": t("Acercar la foto"), oninput: () => { photo.zoom = Number(zoom.value); track(); paint(); changed("zoom"); } });
  zoom.value = String(photo.zoom);
  const track = () => zoom.style.setProperty("--p", `${((photo.zoom - 1) / 2) * 100}%`);
  track();
  const shown = el("button", { type: "button", class: "toggle", role: "switch", "aria-checked": String(look.photo), "aria-label": t("Mostrar la foto"), onclick: () => { look.photo = !look.photo; rebuilt(); } });
  return el("div", { class: "photo has", "data-at": "photo" }, view,
    el("div", {}, el("div", { class: "toggle-row" }, t("Mostrar la foto"), shown), zoom,
      el("div", { class: "line" }, el("label", { class: "quiet small" }, t("Cambiar"), input()), icon(t("Quitar foto"), ICONS.trash, () => { delete resume.photo; look.photo = false; rebuilt(); }))));
}
async function addPhoto(file: File): Promise<void> {
  try {
    const picture = await shrink(file, 1400, "image/jpeg");
    desk.now.photo = { picture, x: 0.5, y: 0.35, zoom: 1 };
    desk.now.look.photo = true;
    open.add("person");
    rebuilt();
  } catch (error) {
    console.error(error);
    toast(t("No pudimos abrir esa imagen."));
  }
}

function sectionCard(resume: Resume, section: Section, at: number): HTMLElement {
  const id = `s-${section.id}`;
  const kind = KIND[section.key];
  const name = section.title.trim() || t(NAMES[section.key]);
  const body: Node[] = [];
  if (kind === "text") body.push(field("Dos o tres frases sobre ti", section, "text", changed, { lines: 4, at: id, hint: "Qué haces, cuántos años llevas y en qué destacas." }));
  else if (kind === "skills") {
    body.push(field("Separadas por comas", section, "text", changed, { lines: 3, at: id, hint: "Excel avanzado, inventarios, atención a clientes" }));
    body.push(el("p", { class: "note" }, t("Para agruparlas, pon un nombre y dos puntos. Por ejemplo: «Programas: Excel, SAP».")));
  } else {
    body.push(el("div", { class: "entries" }, ...section.entries.map((entry, n) => (kind === "languages" ? tongueRow(section, entry, n) : entryCard(section, entry, n)))));
    body.push(el("button", { type: "button", class: "quiet add", onclick: () => {
      const entry = newEntry();
      section.entries.push(entry);
      open.add(entry.id);
      rebuilt();
      desk.find(`e-${entry.id}`);
    } }, line(ICONS.plus, 18), t(ADD[section.key] ?? "Agregar")));
  }
  body.push(el("div", { class: "line end" }, field("Título de la sección", section, "title", (key) => { changed(key); $("b", made).textContent = section.title.trim() || t(NAMES[section.key]); }, { at: `${id}-title` }),
    icon(t("Quitar la sección {0}", name), ICONS.trash, () => {
      resume.sections.splice(resume.sections.indexOf(section), 1);
      rebuilt();
      toast(t("Sección quitada"), { name: t("Deshacer"), run: () => $<HTMLButtonElement>("#undo").click() });
    })));
  const made = card(id, name, body, { at: kind === "text" || kind === "skills" ? undefined : id });
  $<HTMLInputElement>(`[data-at="${id}-title"]`, made).placeholder = TITLES[resume.lang][section.key];
  made.dataset.key = id;
  $("summary", made).append(grip(t("Mover {0}. Arrastra o usa las flechas.", name), made, (from, to) => { moveIn(resume.sections, from, to); rebuilt(); }));
  void at;
  return made;
}

function entryCard(section: Section, entry: Entry, n: number): HTMLElement {
  const words = FIELDS.entries[section.key]!;
  const title = () => [entry.title, entry.org].map((part) => part.trim()).filter(Boolean).join(", ") || t("Sin título");
  if (section.entries.length === 1 && !entry.title && !entry.org) open.add(entry.id);
  const told = (key: string) => { changed(key); $("summary b", made).textContent = title(); };
  const months = [["0", t("Mes")], ...Array.from({ length: 12 }, (_, month) => [String(month + 1), new Intl.DateTimeFormat(LANG, { month: "short" }).format(new Date(2024, month, 1))])] as [string, string][];
  const date = (name: Text, month: "fromMonth" | "toMonth", year: "fromYear" | "toYear") => {
    const when = el("input", { type: "text", inputmode: "numeric", maxLength: 9, placeholder: t("Año"), "aria-label": `${t(name)}: ${t("Año")}`, value: entry[year], oninput: () => { entry[year] = when.value; changed(`${entry.id}-${year}`); } });
    return el("div", { class: "field date" }, el("span", {}, t(name)), el("div", {}, select(`${t(name)}: ${t("Mes")}`, String(entry[month]), months, (value) => { entry[month] = Number(value); changed(); }), when));
  };
  const until = date("Hasta", "toMonth", "toYear");
  const still = el("input", { type: "checkbox", checked: entry.now, onchange: () => { entry.now = still.checked; until.classList.toggle("off", entry.now); changed(); } });
  until.classList.toggle("off", entry.now);
  const body: Node[] = [
    el("div", { class: "pair" },
      field(words[0], entry, "title", told, { at: `e-${entry.id}`, wide: true }),
      field(words[1], entry, "org", told, { at: `${entry.id}-org` }),
      field("Ciudad", entry, "place", changed, { at: `${entry.id}-place` }),
      date("Desde", "fromMonth", "fromYear"), until),
    el("label", { class: "tick" }, still, t(section.key === "work" ? "Trabajo aquí actualmente" : "Sigue en curso")),
    field(words[2], entry, "text", changed, { lines: section.key === "work" ? 4 : 2, at: `${entry.id}-text`, hint: section.key === "work" ? "Un logro por línea, con números si puedes: «Bajé las entregas tardías de 18 % a 5 %»." : "Opcional" }),
  ];
  if (section.key !== "work") body.push(field("Enlace", entry, "link", changed, { at: `${entry.id}-link`, hint: "Opcional" }));
  const made = card(entry.id, title(), body, { tools: [
    icon(t("Quitar {0}", title()), ICONS.trash, () => {
      section.entries.splice(section.entries.indexOf(entry), 1);
      rebuilt();
      toast(t("Quitado"), { name: t("Deshacer"), run: () => $<HTMLButtonElement>("#undo").click() });
    }),
  ] });
  made.classList.add("entry");
  made.dataset.key = entry.id;
  $("summary", made).append(grip(t("Mover {0}. Arrastra o usa las flechas.", title()), made, (from, to) => { moveIn(section.entries, from, to); rebuilt(); }));
  void n;
  return made;
}
function tongueRow(section: Section, entry: Entry, n: number): HTMLElement {
  const row = el("div", { class: "tongue", "data-key": entry.id },
    field("Idioma", entry, "title", changed, { at: `e-${entry.id}`, hint: "Francés" }),
    field("Nivel", entry, "org", changed, { at: `${entry.id}-org`, hint: "Intermedio (B1)", list: "levels" }),
    icon(t("Quitar {0}", entry.title || t("Idioma")), ICONS.trash, () => { section.entries.splice(n, 1); rebuilt(); }));
  row.append(grip(t("Mover {0}. Arrastra o usa las flechas.", entry.title || t("Idioma")), row, (from, to) => { moveIn(section.entries, from, to); rebuilt(); }));
  return row;
}
function adder(resume: Resume): HTMLElement {
  const used = new Set(resume.sections.map((section) => section.key));
  const left = (Object.keys(NAMES) as Key[]).filter((key) => key === "own" || !used.has(key));
  return el("div", { class: "adder" }, el("span", { class: "h" }, t("Agregar sección")),
    el("div", {}, ...left.map((key) => el("button", { type: "button", class: "chip", onclick: () => {
      const section = newSection(key);
      resume.sections.push(section);
      open.add(`s-${section.id}`);
      for (const entry of section.entries) open.add(entry.id);
      rebuilt();
      desk.find(section.entries[0] ? `e-${section.entries[0].id}` : `s-${section.id}`);
    } }, line(ICONS.plus, 16), t(NAMES[key])))),
    el("datalist", { id: "levels" }, ...(["Lengua materna", "Avanzado (C1)", "Intermedio alto (B2)", "Intermedio (B1)", "Básico (A2)"] as const).map((level) => el("option", { value: resume.lang === LANG ? t(level) : resume.lang === "es" ? level : (/\w\d/.exec(level)?.[0] ?? "C2") }))));
}

/* ---------- what is missing ---------- */
const HINTS: Record<Hint, Text> = {
  name: "Falta tu nombre", "email-none": "Falta tu correo", "email-bad": "Tu correo no parece completo", phone: "Falta tu teléfono",
  dates: "Faltan las fechas de {0}", result: "Cuenta qué lograste en {0}", long: "Pasa de dos páginas: deja lo más reciente",
  letters: "Estas letras no están en la tipografía: {0}", "photo-us": "En Estados Unidos y Canadá se envía sin foto", link: "Este enlace no abre: {0}",
};
function drawReview(resume: Resume, pages: number): void {
  const blank = isBlank(resume);
  $("#review-box").hidden = blank;
  if (blank) return;
  const found = review(resume, pages);
  $("#review").replaceChildren(...(found.length
    ? found.slice(0, 6).map(({ hint, at, about }) => {
        const text = about ? t(HINTS[hint], about) : t(HINTS[hint]).replace(" {0}", "");
        return at ? el("button", { type: "button", class: "hint", onclick: () => desk.find(at) }, el("i"), text) : el("p", { class: "hint" }, el("i"), text);
      })
    : [el("p", { class: "hint good" }, line("M6 12.500l4 4 8-9", 16), t("No falta nada. Léelo una vez más en voz alta."))]));
}

/* ---------- the look ---------- */
const change = (edit: (resume: Resume) => void, key = "") => {
  edit(desk.now);
  follow(desk.now);
  changed(key);
};
const tiles = bindTiles("designs", (value) => change(({ look }) => (look.design = value as Resume["look"]["design"])));
const colors = bindColors((color, key) => change(({ look }) => (look.color = color), key));
const paper = bindSeg("paper", (value) => change(({ look }) => (look.paper = value as Paper)));
const fit = bindToggle("fit", (on) => change(({ look }) => (look.fit = on)));
const size = bindRange("size", (value) => t("{0} pt", value), (value) => change(({ look }) => (look.size = value), "size"));
const gap = bindRange("gap", (value) => t("{0} %", Math.round(value * 100)), (value) => change(({ look }) => (look.gap = value), "gap"));
const language = $<HTMLSelectElement>("#lang");
language.addEventListener("change", () => { desk.now.lang = language.value as Resume["lang"]; rebuilt(); });

void desk.start();
