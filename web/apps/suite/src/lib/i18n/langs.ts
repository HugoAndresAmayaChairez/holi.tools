/**
 * Every language of the site and what changes with it besides the words.
 * How to add one: `languages.md`.
 */
export type Lang = "en" | "es" | "pt" | "fr" | "de" | "it";
export interface Facts {
  id: Lang;
  /** Its own name, as people look for it in a menu. */
  name: string;
  /** How dates and numbers are written. */
  locale: string;
  /** Name of the text reader of this language in Tesseract. */
  reader: string;
  /** Paper people have at home. */
  paper: "letter" | "a4";
  /** Country assumed for phones when the browser does not say. */
  country: string;
}
export const LANGS: Facts[] = [
  { id: "en", name: "English", locale: "en-US", reader: "eng", paper: "letter", country: "US" },
  { id: "es", name: "Español", locale: "es-MX", reader: "spa", paper: "letter", country: "MX" },
  { id: "pt", name: "Português", locale: "pt-BR", reader: "por", paper: "a4", country: "BR" },
];
export const factsOf = (lang: string): Facts => LANGS.find((item) => item.id === lang) ?? LANGS[1];
/** The languages the text reader offers on a page, with their names: its own, or Spanish on the English one, and English. */
export function tonguesIn(lang: Lang): [reader: string, name: string][] {
  const names = new Intl.DisplayNames(factsOf(lang).locale, { type: "language" });
  const name = (id: Lang) => names.of(id)!.replace(/^./, (letter) => letter.toUpperCase());
  const own = lang === "en" ? "es" : lang;
  return [[factsOf(own).reader, name(own)], ["eng", name("en")]];
}
