export const LANGS = ["en", "es", "pt", "fr", "de", "it"] as const;
export type Lang = (typeof LANGS)[number];
export type PageKind = "links" | "menu" | "card";

/** One line of a page. In a menu `b` is the price; in links it is the address. */
export interface Row {
  a: string;
  b: string;
  /** Small print under the name. */
  c: string;
  /** A heading for the lines that follow. */
  head: boolean;
}
export const CARD_FIELDS = ["role", "org", "tel", "wa", "mail", "web", "place"] as const;
export type CardField = (typeof CARD_FIELDS)[number];
export type Card = Record<CardField, string>;

export interface Page {
  kind: PageKind;
  lang: Lang;
  title: string;
  about: string;
  /** A small picture as a data address, or empty. */
  photo: string;
  theme: string;
  links: Row[];
  menu: Row[];
  card: Card;
  /** Whether search engines may show it. */
  listed: boolean;
}

export const THEMES: Record<string, { bg: string; fg: string }> = {
  sun: { bg: "#ffd23f", fg: "#17151f" },
  paper: { bg: "#ffffff", fg: "#17151f" },
  night: { bg: "#17151f", fg: "#ffffff" },
  violet: { bg: "#4b3fd0", fg: "#ffffff" },
  rose: { bg: "#ffd9e7", fg: "#8a1746" },
};

export const LIMITS = { title: 80, about: 300, name: 80, note: 200, price: 24, address: 2048, links: 40, menu: 200, field: 200, photo: 160_000 };

const PHOTO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const words = (raw: unknown, most: number) => (typeof raw === "string" ? raw.slice(0, most) : "");
const rows = (raw: unknown, most: number, second: number): Row[] =>
  (Array.isArray(raw) ? raw : []).slice(0, most).map((row) => ({
    a: words(row?.a, LIMITS.name),
    b: words(row?.b, second),
    c: words(row?.c, LIMITS.note),
    head: row?.head === true,
  }));

export const emptyPage = (kind: PageKind, lang: Lang): Page => readPage({ kind, lang });

/** A page with every part in place and within its limits, whatever comes in. */
export function readPage(raw: unknown): Page {
  const page = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const card = (page.card && typeof page.card === "object" ? page.card : {}) as Record<string, unknown>;
  const photo = words(page.photo, LIMITS.photo + 1);
  return {
    kind: page.kind === "menu" || page.kind === "card" ? page.kind : "links",
    lang: LANGS.includes(page.lang as Lang) ? (page.lang as Lang) : "es",
    title: words(page.title, LIMITS.title),
    about: words(page.about, LIMITS.about),
    photo: photo.length <= LIMITS.photo && PHOTO.test(photo) ? photo : "",
    theme: typeof page.theme === "string" && Object.hasOwn(THEMES, page.theme) ? page.theme : "sun",
    links: rows(page.links, LIMITS.links, LIMITS.address),
    menu: rows(page.menu, LIMITS.menu, LIMITS.price),
    card: Object.fromEntries(CARD_FIELDS.map((key) => [key, words(card[key], LIMITS.field)])) as Card,
    listed: page.listed === true,
  };
}

/** What gets published: only the kind in use, without the lines left blank. */
export function toPublish(page: Page): Page {
  const kept = (list: Row[]) => list.filter((row) => row.a.trim() || row.b.trim());
  const blank = readPage({}).card;
  return {
    ...page,
    links: page.kind === "links" ? kept(page.links) : [],
    menu: page.kind === "menu" ? kept(page.menu) : [],
    card: page.kind === "card" ? page.card : blank,
  };
}
