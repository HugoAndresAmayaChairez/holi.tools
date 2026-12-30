export interface Contact {
  name: string;
  tel?: string;
  mail?: string;
  org?: string;
  role?: string;
  web?: string;
  place?: string;
}
export const escapeCard = (text: string): string =>
  text.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
export const cardLines = (rows: [string, string][]): string =>
  rows.filter(([, text]) => text).map(([key, text]) => `${key}:${text}`).join("\r\n");
/** One value per line: a break inside it would start another field. */
const flat = (text = "") => text.replace(/[\r\n]+/g, " ").trim();

/** A contact any phone can save. `web` and `tel` must already be complete. */
export function vcard({ name, tel, mail, org, role, web, place }: Contact): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  return cardLines([
    ["BEGIN", "VCARD"],
    ["VERSION", "3.0"],
    ["N", `${escapeCard(rest.join(" "))};${escapeCard(first)};;;`],
    ["FN", escapeCard(name.trim())],
    ["ORG", escapeCard(org?.trim() ?? "")],
    ["TITLE", escapeCard(role?.trim() ?? "")],
    ["TEL", flat(tel)],
    ["EMAIL", flat(mail)],
    ["URL", flat(web)],
    ["ADR", place?.trim() ? `;;${escapeCard(place.trim())};;;;` : ""],
    ["END", "VCARD"],
  ]);
}
