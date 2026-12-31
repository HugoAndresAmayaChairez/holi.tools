import { title, type Entry } from "./books";

export interface Naming {
  name: "full" | "uuid" | "file";
  folders: "none" | "month" | "person";
}
/** Letters with accents stay; what a system rejects does not. */
export const safeName = (text: string, most = 100): string =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, most).replace(/[. ]+$/, "") || "Factura";

/** A path for each invoice, without its extension and never twice the same. */
export function nameFiles(entries: Entry[], { name, folders }: Naming): string[] {
  const taken = new Set<string>();
  return entries.map(({ invoice, side, file }) => {
    const other = side === "out" ? invoice.to : invoice.from;
    const who = other.name || other.rfc;
    const own = name === "uuid" ? invoice.uuid || title(invoice) : name === "file" ? file.replace(/\.xml$/i, "") : `${invoice.date.slice(0, 10)} ${safeName(who, 48)} ${title(invoice)}`;
    const folder = folders === "month" ? `${invoice.date.slice(0, 7) || "Sin fecha"}/` : folders === "person" ? `${safeName(who, 60)}/` : "";
    for (let copy = 1; ; copy++) {
      const made = folder + safeName(own) + (copy > 1 ? ` (${copy})` : "");
      if (taken.has(made.toLowerCase())) continue;
      taken.add(made.toLowerCase());
      return made;
    }
  });
}
