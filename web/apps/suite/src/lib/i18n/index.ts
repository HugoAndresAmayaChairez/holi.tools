import { en } from "./en";

export type Lang = "en" | "es";
export type Text = keyof typeof en;
export type Say = (text: Text, ...values: (string | number)[]) => string;

/** Translator for a page being built. */
export const say = (lang: Lang): Say => (text, ...values) =>
  (lang === "en" ? en[text] : text).replace(/\{(\d)\}/g, (_, at) => String(values[at]));

/**
 * Language of the page this code runs in. Workers have no page, so whoever
 * starts one passes the language as its name.
 */
export const LANG: Lang = (globalThis.document?.documentElement.lang || globalThis.self?.name) === "en" ? "en" : "es";
export const LOCALE = LANG === "en" ? "en-US" : "es-MX";
export const t = say(LANG);
/** One thing or many. */
export const count = (amount: number, one: Text, many: Text): string => t(amount === 1 ? one : many, amount);
