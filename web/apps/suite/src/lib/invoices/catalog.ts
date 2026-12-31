import lists from "./catalogs.json";

/** The SAT's own lists, taken from the catalogues of Anexo 20 and its complements. */
export type List = keyof typeof lists;
const all = lists as Record<List, Record<string, string>>;

export const nameOf = (list: List, key: string): string => all[list][key] ?? "";
/** "03 Transferencia electrónica de fondos", or what the file says when the list does not have it. */
export const both = (list: List, key: string): string => (key ? `${key} ${nameOf(list, key)}`.trim() : "");
