import { de } from "./de";
import { en } from "./en";
import { fr } from "./fr";
import { it } from "./it";
import type { Lang } from "./langs";
import { pt } from "./pt";
import type { Pack } from "./types";

const none = { pages: {}, landings: {}, search: {}, empty: "", tools: {}, news: {} };
/**
 * Every language with its texts. Only the build reads this; a browser gets its own language (`carry.ts`).
 * The texts of Spanish are the keys, and English and Spanish keep pages, guides, searches and privacy in the common lists.
 */
export const PACKS: Record<Exclude<Lang, "en" | "es">, Pack> & Record<"en" | "es", Omit<Pack, "privacy">> = {
  en: { ...none, words: en },
  es: { ...none, words: {} as Pack["words"] },
  pt,
  fr,
  de,
  it,
};
