import { factsOf, type Lang } from "./langs";
import type { Carried, Text } from "./types";

export type { Lang } from "./langs";
export type { Text } from "./types";
export type Say = (text: Text, ...values: (string | number)[]) => string;

/** While building, every language. In a browser this is empty: see `carried`. */
export const PACKS = import.meta.env.SSR ? (await import("./packs")).PACKS : undefined;

/** `<script src="/words/pt.….js">` leaves this before any other script runs. */
declare global {
  // eslint-disable-next-line no-var
  var holi: Carried | undefined;
}
/** Workers have no page: whoever starts one passes the language and its file as its name. */
const [named, file] = (globalThis.document ? "" : (globalThis.self?.name ?? "")).split(" ");
function load(): Carried | undefined {
  if (globalThis.holi || !file) return globalThis.holi;
  // The texts are needed before the first message arrives, and the page already has this file in its cache.
  const ask = new XMLHttpRequest();
  ask.open("GET", file, false);
  ask.send();
  return JSON.parse(ask.responseText.slice(ask.responseText.indexOf("{")));
}
/** What this page or worker carries. Nothing in Spanish, whose texts are the keys. */
export const carried = import.meta.env.SSR ? undefined : load();

/** Translator for a page being built or, in a browser, for the page that is open. */
export const say = (lang: Lang): Say => {
  const words: Partial<Record<Text, string>> | undefined = lang === "es" ? undefined : PACKS ? PACKS[lang].words : carried?.words;
  return (text, ...values) => {
    const found = words ? words[text] : text;
    // A page is never published with a text of another language.
    if (found === undefined && PACKS) throw new Error(`Missing in "${lang}": ${text}`);
    return (found ?? text).replace(/\{(\d)\}/g, (_, at) => String(values[at]));
  };
};

/** Language of the page this code runs in. */
export const LANG: Lang = factsOf(globalThis.document?.documentElement.lang || named).id;
/** Paper, phones and dates of this language. */
export const HERE = factsOf(LANG);
export const LOCALE = HERE.locale;
/** Starts a worker that writes texts: `speaker(Speaker)`, with `import Speaker from "….worker?worker"`. It gets the language as its name. */
export const speaker = (Kind: new () => Worker): Worker =>
  new (Kind as new (options: WorkerOptions) => Worker)({ name: carried ? `${LANG} ${carried.url}` : LANG });
export const t = say(LANG);
/** One thing or many. */
export const count = (amount: number, one: Text, many: Text): string => t(amount === 1 ? one : many, amount);
