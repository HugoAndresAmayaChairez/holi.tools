/** A résumé as the person writes it, and the data its designs receive. No browser and no Typst here. */
import type { Lang } from "../i18n";

export type DocLang = Lang;
export type Paper = "us-letter" | "a4";
export type Kind = "text" | "entries" | "skills" | "languages";
export type Key = "profile" | "work" | "study" | "skills" | "languages" | "courses" | "projects" | "volunteer" | "own";

export interface Entry {
  id: string;
  title: string;
  org: string;
  place: string;
  /** Years are kept as typed; a month of 0 means only the year is shown. */
  fromMonth: number;
  fromYear: string;
  toMonth: number;
  toYear: string;
  now: boolean;
  link: string;
  text: string;
}
export interface Section {
  id: string;
  key: Key;
  /** Empty means the usual name in the language of the résumé. */
  title: string;
  text: string;
  entries: Entry[];
}
export interface Look {
  design: Design;
  color: string;
  paper: Paper;
  /** Text size in points. */
  size: number;
  /** Space between things; 1 is normal. */
  gap: number;
  /** Shrink a little when that saves the last page. */
  fit: boolean;
  photo: boolean;
}
export interface Person {
  name: string;
  role: string;
  email: string;
  phone: string;
  place: string;
  links: string;
}
export interface Resume {
  id: string;
  label: string;
  at: number;
  lang: DocLang;
  person: Person;
  sections: Section[];
  look: Look;
  photo?: { picture: Blob; x: number; y: number; zoom: number };
}

export const DESIGNS = ["claro", "suizo", "clasico", "revista", "columna", "bloque"] as const;
export type Design = (typeof DESIGNS)[number];
export const KIND: Record<Key, Kind> = {
  profile: "text", work: "entries", study: "entries", skills: "skills", languages: "languages",
  courses: "entries", projects: "entries", volunteer: "entries", own: "entries",
};
/** Names that people and programs both recognize. */
export const TITLES: Record<DocLang, Record<Key, string>> = {
  es: { profile: "Perfil", work: "Experiencia", study: "Educación", skills: "Habilidades", languages: "Idiomas", courses: "Cursos y certificados", projects: "Proyectos", volunteer: "Voluntariado", own: "Otra sección" },
  en: { profile: "Profile", work: "Experience", study: "Education", skills: "Skills", languages: "Languages", courses: "Certifications", projects: "Projects", volunteer: "Volunteering", own: "Other" },
  pt: { profile: "Resumo", work: "Experiência profissional", study: "Formação acadêmica", skills: "Habilidades", languages: "Idiomas", courses: "Cursos e certificados", projects: "Projetos", volunteer: "Trabalho voluntário", own: "Outra seção" },
  fr: { profile: "Profil", work: "Expérience professionnelle", study: "Formation", skills: "Compétences", languages: "Langues", courses: "Formations et certifications", projects: "Projets", volunteer: "Bénévolat", own: "Autre rubrique" },
  de: { profile: "Profil", work: "Berufserfahrung", study: "Ausbildung", skills: "Kenntnisse", languages: "Sprachen", courses: "Weiterbildung", projects: "Projekte", volunteer: "Ehrenamt", own: "Weiteres" },
  it: { profile: "Profilo", work: "Esperienza lavorativa", study: "Istruzione e formazione", skills: "Competenze", languages: "Lingue", courses: "Corsi e certificati", projects: "Progetti", volunteer: "Volontariato", own: "Altra sezione" },
};
const MONTHS: Record<DocLang, string[]> = {
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  pt: ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"],
  fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
  de: ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."],
  it: ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"],
};
const NOW: Record<DocLang, string> = { es: "actual", en: "present", pt: "atual", fr: "aujourd’hui", de: "heute", it: "oggi" };

export const newId = (): string => Math.random().toString(36).slice(2, 9);
export const newEntry = (some: Partial<Entry> = {}): Entry => ({
  id: newId(), title: "", org: "", place: "", fromMonth: 0, fromYear: "", toMonth: 0, toYear: "", now: false, link: "", text: "", ...some,
});
export const newSection = (key: Key, some: Partial<Section> = {}): Section => ({
  id: newId(), key, title: "", text: "", entries: KIND[key] === "entries" || KIND[key] === "languages" ? [newEntry()] : [], ...some,
});
export const newResume = (lang: DocLang, paper: Paper, look: Partial<Look> = {}): Resume => ({
  id: newId(), label: "", at: Date.now(), lang,
  person: { name: "", role: "", email: "", phone: "", place: "", links: "" },
  sections: (["profile", "work", "study", "skills", "languages"] as const).map((key) => newSection(key)),
  look: { design: "claro", color: "#4b3fd0", paper, size: 10, gap: 1, fit: true, photo: false, ...look },
});
/** A copy whose changes do not touch the original. */
export const copyOf = (from: Resume, label: string): Resume => ({ ...structuredClone(from), id: newId(), label, at: Date.now() });

/** A number and its % stay on the same line. */
export const whole = (text: string): string => text.replace(/(\d) %/g, "$1\u00a0%");

/** Lines without the bullet that was typed or pasted. */
export const linesOf = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.replace(/^\s*[-–—•·*▪●◦]\s+/, "").replace(/\s+/g, " ").trim()).filter(Boolean).map(whole);

export function datesOf(entry: Entry, lang: DocLang): string {
  const one = (month: number, year: string) => (year.trim() ? [month ? MONTHS[lang][month - 1] : "", year.trim()].filter(Boolean).join(" ") : "");
  const from = one(entry.fromMonth, entry.fromYear);
  const to = entry.now ? NOW[lang] : one(entry.toMonth, entry.toYear);
  if (!from && entry.now) return "";
  return from && to && from !== to ? `${from} – ${to}` : from || to;
}
/** A web address people can open, or nothing. */
export function webOf(text: string): string {
  const clean = text.trim();
  if (!clean || /\s/.test(clean)) return "";
  try {
    const url = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.href : "";
  } catch {
    return "";
  }
}
const shown = (text: string) => text.trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
export const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());

/** Skills come as a list, or as groups: "Ventas: CRM, negociación". */
export function groupsOf(text: string): { name: string; items: string[] }[] {
  const groups: { name: string; items: string[] }[] = [];
  for (const line of linesOf(text)) {
    const named = /^([^:,;]{1,40}):\s+(.+)$/.exec(line);
    const items = (named ? named[2] : line).split(/[,;•|]/).map((item) => item.trim().replace(/\.$/, "")).filter(Boolean);
    const last = groups.at(-1);
    if (!named && last && !last.name) last.items.push(...items);
    else groups.push({ name: named ? named[1].trim() : "", items });
  }
  return groups.filter((group) => group.items.length);
}
const filled = (entry: Entry) => !!(entry.title || entry.org || entry.place || entry.text || entry.fromYear || entry.toYear || entry.link).trim();
export const sectionHas = (section: Section): boolean => !!section.text.trim() || section.entries.some(filled);
export const isBlank = (resume: Resume): boolean =>
  !Object.values(resume.person).some((value) => value.trim()) && !resume.sections.some(sectionHas) && !resume.photo;

/** What the designs read. `at` says which field a piece came from, so that touching it opens that field. */
export function cook(resume: Resume, preview: boolean) {
  const { person, look, lang } = resume;
  const links = person.links.split(/[\n,]+/).map((link) => link.trim()).filter(Boolean);
  const phone = person.phone.trim();
  const dial = phone.replace(/[^\d+]/g, "");
  return {
    lang, preview, paper: look.paper, size: look.size, gap: look.gap, color: look.color, photo: look.photo && !!resume.photo,
    name: person.name.trim(), role: person.role.trim(),
    contacts: [
      { kind: "email", text: person.email.trim(), url: isEmail(person.email) ? `mailto:${person.email.trim()}` : "", at: "email" },
      { kind: "phone", text: phone, url: dial.length >= 7 ? `tel:${dial}` : "", at: "phone" },
      { kind: "place", text: person.place.trim(), url: "", at: "place" },
      ...links.map((link) => ({ kind: "link", text: shown(link), url: webOf(link), at: "links" })),
    ].filter((contact) => contact.text),
    sections: resume.sections.filter(sectionHas).map((section) => ({
      at: `s-${section.id}`, key: section.key, kind: KIND[section.key],
      title: section.title.trim() || TITLES[lang][section.key],
      text: linesOf(section.text),
      groups: KIND[section.key] === "skills" ? groupsOf(section.text) : [],
      entries: section.entries.filter(filled).map((entry) => {
        const lines = linesOf(entry.text);
        return {
          at: `e-${entry.id}`, title: entry.title.trim(), org: entry.org.trim(), place: entry.place.trim(), dates: datesOf(entry, lang),
          link: { text: shown(entry.link), url: webOf(entry.link) }, text: lines.length === 1 ? lines[0] : "", points: lines.length > 1 ? lines : [],
        };
      }),
    })),
  };
}
export type Cooked = ReturnType<typeof cook>;

/** What the fonts of public/fonts/docs can draw. Keep it in step with them. */
const DRAWN = [[0, 0x24f], [0x2bb, 0x2dd], [0x300, 0x328], [0x1e00, 0x1eff], [0x2000, 0x209f], [0x20a0, 0x20bf], [0x2113], [0x2116], [0x2122], [0x2190, 0x2193], [0x2212], [0x2215], [0x2022], [0x25cf]];
/** The letters that would come out empty in the PDF. */
export const missing = (text: string): string[] => [...new Set(text)].filter((letter) => {
  const code = letter.codePointAt(0)!;
  return !DRAWN.some(([from, to = from]) => code >= from && code <= to);
});
/** Letters that the fonts of the designs do not have. */
export function strangeLetters(data: Cooked): string[] {
  const all = JSON.stringify([data.name, data.role, data.contacts, data.sections]);
  return missing(all);
}

/** Fonts of each design, as named in `public/fonts/docs/`. */
export const FONTS: Record<Design, string[]> = {
  claro: ["onest"], suizo: ["archivo"], clasico: ["garamond", "garamond-italic"], revista: ["fraunces", "instrument"], columna: ["figtree"], bloque: ["bricolage", "figtree"],
};

export type Hint =
  | "name" | "email-none" | "email-bad" | "phone" | "dates" | "result" | "long" | "letters" | "photo-us" | "link";
/** Things a recruiter would miss. Facts only: nobody can score a résumé from here. */
export function review(resume: Resume, pages: number): { hint: Hint; at: string; about?: string }[] {
  const { person, sections, look } = resume;
  const found: { hint: Hint; at: string; about?: string }[] = [];
  if (!person.name.trim()) found.push({ hint: "name", at: "name" });
  if (!person.email.trim()) found.push({ hint: "email-none", at: "email" });
  else if (!isEmail(person.email)) found.push({ hint: "email-bad", at: "email" });
  if (!person.phone.trim()) found.push({ hint: "phone", at: "phone" });
  const bad = person.links.split(/[\n,]+/).map((link) => link.trim()).find((link) => link && !webOf(link));
  if (bad) found.push({ hint: "link", at: "links", about: bad });
  for (const section of sections.filter((one) => one.key === "work")) {
    for (const entry of section.entries.filter(filled)) {
      const about = entry.title.trim() || entry.org.trim();
      if (!entry.fromYear.trim() && !entry.toYear.trim()) found.push({ hint: "dates", at: `e-${entry.id}`, about });
      if (!linesOf(entry.text).length) found.push({ hint: "result", at: `e-${entry.id}`, about });
    }
  }
  if (pages > 2) found.push({ hint: "long", at: "" });
  if (resume.lang === "en" && look.photo && resume.photo) found.push({ hint: "photo-us", at: "photo" });
  const strange = strangeLetters(cook(resume, false));
  if (strange.length) found.push({ hint: "letters", at: "", about: strange.slice(0, 6).join(" ") });
  return found;
}
/** Rebuild a résumé from a backup, taking only what is known. */
export function readResume(found: unknown, shape: <T>(model: T, from: unknown) => T): Resume | null {
  if (!found || typeof found !== "object") return null;
  const from = found as Partial<Resume>;
  const model = newResume("es", "us-letter");
  const made = shape({ ...model, sections: [] as Section[] }, from);
  const list = Array.isArray(from.sections) ? from.sections : [];
  made.id = newId();
  made.sections = list.filter((one) => one && Object.hasOwn(KIND, one.key)).slice(0, 30).map((one) => {
    const section = shape({ ...newSection(one.key), key: "" as string, entries: [] as Entry[] }, one) as Section;
    section.id = newId();
    section.entries = (Array.isArray(one.entries) ? one.entries : []).slice(0, 60).map((entry) => ({ ...shape(newEntry(), entry), id: newId() }));
    return section;
  });
  if (!Object.hasOwn(TITLES, made.lang)) made.lang = "es";
  if (!DESIGNS.includes(made.look.design)) made.look.design = "claro";
  if (!/^#[\da-f]{6}$/i.test(made.look.color)) made.look.color = "#4b3fd0";
  if (made.look.paper !== "a4") made.look.paper = "us-letter";
  made.look.size = Math.min(13, Math.max(8, made.look.size));
  made.look.gap = Math.min(1.8, Math.max(0.5, made.look.gap));
  for (const entry of made.sections.flatMap((section) => section.entries))
    for (const key of ["fromMonth", "toMonth"] as const) if (!Number.isInteger(entry[key]) || entry[key] < 0 || entry[key] > 12) entry[key] = 0;
  if (from.photo?.picture instanceof Blob) made.photo = { picture: from.photo.picture, ...shape({ x: 0.5, y: 0.4, zoom: 1 }, from.photo) };
  return made;
}
