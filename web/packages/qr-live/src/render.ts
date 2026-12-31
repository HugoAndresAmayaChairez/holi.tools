import { readLink, readTarget } from "./address";
import { THEMES, type Lang, type Page, type Row } from "./page";
import { vcard } from "./vcard";

const MARKS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (mark) => MARKS[mark]);

const WORDS = {
  es: { save: "Guardar contacto", tel: "Teléfono", mail: "Correo", web: "Sitio web", place: "Dirección", made: "Página creada con Holi", report: "Reportar", photo: "Foto de {0}" },
  en: { save: "Save contact", tel: "Phone", mail: "Email", web: "Website", place: "Address", made: "Page made with Holi", report: "Report", photo: "Photo of {0}" },
  pt: { save: "Salvar contato", tel: "Telefone", mail: "E-mail", web: "Site", place: "Endereço", made: "Página criada com o Holi", report: "Denunciar", photo: "Foto de {0}" },
  fr: { save: "Enregistrer le contact", tel: "Téléphone", mail: "E-mail", web: "Site web", place: "Adresse", made: "Page créée avec Holi", report: "Signaler", photo: "Photo de {0}" },
  de: { save: "Kontakt speichern", tel: "Telefon", mail: "E-Mail", web: "Website", place: "Adresse", made: "Seite mit Holi erstellt", report: "Melden", photo: "Foto von {0}" },
  it: { save: "Salva contatto", tel: "Telefono", mail: "E-mail", web: "Sito web", place: "Indirizzo", made: "Pagina creata con Holi", report: "Segnala", photo: "Foto di {0}" },
} satisfies Record<Lang, Record<string, string>>;

const digits = (text: string) => text.replace(/\D/g, "");
const phone = (text: string) => (text.trim().startsWith("+") ? "+" : "") + digits(text);
export const mapOf = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
const anchor = (to: string, look: string, inner: string) =>
  `<a class="${look}" href="${escapeHtml(to)}" rel="nofollow noopener noreferrer">${inner}</a>`;

/** Every address a page sends people to, to check them before publishing. */
export function linksOf(page: Page): string[] {
  const all = page.kind === "links" ? page.links.filter((row) => !row.head).map((row) => row.b) : page.kind === "card" ? [page.card.web] : [];
  return all.map((text) => readLink(text)).filter((to) => readTarget(to));
}

function line(row: Row, page: Page): string {
  if (row.head) return row.a.trim() && `<h2>${escapeHtml(row.a)}</h2>`;
  const name = escapeHtml(row.a.trim() || row.b);
  if (page.kind === "menu") {
    return `<div class="dish"><span><b>${name}</b>${row.c.trim() && `<small>${escapeHtml(row.c)}</small>`}</span><span class="price">${escapeHtml(row.b)}</span></div>`;
  }
  const to = readLink(row.b);
  return to && anchor(to, "button", name);
}

function card(page: Page, save: string): string {
  const { card } = page;
  const t = WORDS[page.lang];
  const rows: [string, string, string][] = [
    [t.tel, card.tel, digits(card.tel) && `tel:${phone(card.tel)}`],
    ["WhatsApp", card.wa, digits(card.wa) && `https://wa.me/${digits(card.wa)}`],
    [t.mail, card.mail, readLink(card.mail).startsWith("mailto:") ? readLink(card.mail) : ""],
    [t.web, card.web, readTarget(readLink(card.web))],
    [t.place, card.place, card.place.trim() && mapOf(card.place.trim())],
  ];
  const shown = rows
    .filter(([, text]) => text.trim())
    .map(([name, text, to]) => {
      const inner = `<small>${name}</small><b>${escapeHtml(text.replace(/^https?:\/\//i, ""))}</b>`;
      return to ? anchor(to, "fact", inner) : `<div class="fact">${inner}</div>`;
    });
  return shown.join("") + (page.title.trim() ? anchor(save, "button save", t.save) : "");
}

export const contactOf = (page: Page): string =>
  vcard({
    name: page.title,
    ...page.card,
    tel: phone(page.card.tel || page.card.wa),
    web: readTarget(readLink(page.card.web)),
  });

/** Styles of a page. Everything hangs from `.hp`, so the editor can show it inside its own page. */
export const PAGE_CSS = `.hp{box-sizing:border-box;min-height:100%;display:flex;flex-direction:column;max-width:560px;margin:0 auto;padding:48px 22px 26px;font:500 17px/1.45 "Onest Variable",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.hp *{box-sizing:border-box}
.hp a{color:inherit}
.hp .photo{width:92px;height:92px;border-radius:26px;object-fit:cover;margin-bottom:20px;display:block}
.hp h1{margin:0;font:800 clamp(28px,9vw,38px)/1.06 "Unbounded Variable",system-ui,sans-serif;letter-spacing:-.05em;overflow-wrap:anywhere}
.hp .about{margin:12px 0 0;font-size:16px;white-space:pre-line;overflow-wrap:anywhere}
.hp .list{margin:26px 0 30px}
.hp h2{margin:30px 0 12px;font:800 19px/1.2 "Unbounded Variable",system-ui,sans-serif;letter-spacing:-.04em;overflow-wrap:anywhere}
.hp h2:first-child{margin-top:0}
.hp .button{display:block;padding:17px;margin-bottom:10px;border-radius:16px;background:var(--fg);color:var(--bg);font-weight:700;text-align:center;text-decoration:none;overflow-wrap:anywhere;transition:transform .28s cubic-bezier(.3,1.7,.5,1)}
.hp .button:hover{transform:translateY(-2px)}
.hp .button:active{transform:scale(.97)}
.hp .save{margin-top:22px}
.hp .dish{display:flex;justify-content:space-between;gap:14px;padding:15px 0;border-top:2px solid var(--rule);overflow-wrap:anywhere}
.hp b{font-weight:700}
.hp small{display:block;font-size:14px;line-height:1.4}
.hp .price{font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
.hp .fact{display:block;padding:12px 0;border-top:2px solid var(--rule);text-decoration:none;overflow-wrap:anywhere}
.hp a.fact:hover b{text-decoration:underline}
.hp .fact b{font-size:18px}
.hp footer{margin-top:auto;display:flex;justify-content:space-between;gap:12px;font-size:13px}
.hp :focus-visible{outline:3px solid currentColor;outline-offset:3px}
@media(prefers-reduced-motion:reduce){.hp *{transition:none!important}}`;

export interface Places {
  /** The short address of the page, without a slash at the end. */
  self: string;
  /** Holi's own site. */
  home: string;
}

/** The page itself. The server wraps it in a document and the editor shows it as is. */
export function renderPage(page: Page, places: Places): string {
  const { bg, fg } = THEMES[page.theme] ?? THEMES.sun;
  const t = WORDS[page.lang];
  const under = page.kind === "card" ? [page.card.role, page.card.org].filter((text) => text.trim()).join(", ") : "";
  const about = [under, page.about.trim()].filter(Boolean).join("\n");
  const list = page.kind === "card" ? card(page, `${places.self}.vcf`) : (page.kind === "menu" ? page.menu : page.links).map((row) => line(row, page)).join("");
  return `<main class="hp" style="--bg:${bg};--fg:${fg};--rule:${fg}2b;color:${fg};background:${bg}">${
    page.photo && `<img class="photo" src="${page.photo}" alt="${escapeHtml(t.photo.replace("{0}", page.title))}">`
  }<h1>${escapeHtml(page.title)}</h1>${about && `<p class="about">${escapeHtml(about)}</p>`}<div class="list">${list}</div><footer><a href="${escapeHtml(places.home)}">${t.made}</a><a href="${escapeHtml(places.self)}+">${t.report}</a></footer></main>`;
}
