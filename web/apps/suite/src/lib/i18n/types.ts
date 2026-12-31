import type { PageId, Words as Page } from "../site";
import type { Copy } from "../landings";
import type { en } from "./en";
import type { invoices } from "./invoices";
import type { speak } from "./speak";

export type Text = keyof typeof en;
/**
 * What a language may leave out: only the texts of whole tools it does not
 * publish. TypeScript asks for all the others.
 */
type Local = Exclude<keyof typeof invoices | keyof typeof speak, Shared>;
/** Texts written for one of those tools that others use too. */
type Shared = "Quitar todas" | "Descargar Excel" | "Desde la página" | "Qué ver" | "Anterior" | "Siguiente" | "Tu logo" | "Por revisar" | "Pago";
export type Words = Record<Exclude<Text, Local>, string> & Partial<Record<Local, string>>;

/** Everything one language says, in the folder with its name. */
export interface Pack {
  words: Words;
  /** Pages it has. A page that is missing here does not exist in this language, and nothing links to it. */
  pages: Partial<Record<PageId, Page>>;
  /** Pages of one task, by the id of the task. */
  landings: Record<string, Copy>;
  /** What people type to look for each task, without accents. */
  search: Record<string, string>;
  /** Words that say nothing in a search: articles, "how to", "I want". */
  empty: string;
  /** Tools whose name is a word that changes with the language. */
  tools: Record<string, string>;
  /** What is new, by version. Only those released since the language exists. */
  news: Record<string, string[]>;
  /** Privacy page. It says what the tools of this language really do. */
  privacy: Policy;
}
export interface Policy {
  title: string;
  lead: string;
  /** Title and text of each section. */
  parts: string[][];
  ask: string;
  report: string;
  note: string;
  licenses: string;
}
/** The part of a pack a page needs while it is open. It travels in a file of its own, so nobody downloads the other languages. */
export interface Carried {
  words: Partial<Record<Text, string>>;
  paths: Partial<Record<PageId, string>>;
  search: Record<string, string>;
  empty: string;
  tools: Record<string, string>;
  /** Where this file is, for the workers. */
  url: string;
}
