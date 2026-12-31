import { LANG } from "../i18n";
import { fold, formatOf, isBlank, isDate, isStyled, show, type Cell } from "./cell";

export type Kind = "text" | "name" | "phone" | "email" | "date" | "number" | "code" | "zip";
export const KINDS: Kind[] = ["text", "name", "phone", "email", "date", "number", "code", "zip"];

/** Other ways to title the same column. The first words of each group are the most common. */
const SAME: [group: string, kind: Kind, pattern: RegExp][] = [
  ["email", "email", /^(e ?mails?|mails?|correos?( electronicos?)?|direccion de correo( electronico)?|email address|e ?mail 1 value|endereco de e ?mail|courriels?|adresses? (e )?mail|e ?mail adresse|mail adresse|indirizz[oi] (e ?)?mail|posta elettronica)$/],
  ["phone", "phone", /^((n(o|um|umero)?|numero) (de |del )?)?(tel|tels|telefonos?|celular|cel|movil|telefono (celular|movil|1|principal)|whats ?app|whats|wa|phone( number)?|mobile( phone)?|cell( phone)?|phone 1 value|contacto telefonico|(numero de )?telefones?( celular| fixo)?|fone|telemovel|((n|no|num|numero) (de )?)?(telephones?|portable|mobile)( portable| fixe| mobile)?|telefon(nummer)?|tel nr|handy(nummer)?|mobil(nummer|telefon)?|rufnummer|(numero (di )?)?(telefono|cellulare|cell)( cellulare)?)$/],
  ["name", "name", /^(nombres?( completos?)?|nombre y apellidos?|nombre (del? )?(clientes?|contacto|alumn[oa]s?|emplead[oa]s?|participante|invitad[oa]s?|paciente)|clientes?|contactos?|full name|names?|customer( name)?|nomes?( completo)?|nome e sobrenome|noms?( complet)?|nom et prenom|(vollstandiger|ganzer) name|vor und (nach|zu)name|kunden?(name)?|client[ei]?|nome e cognome|nominativo)$/],
  ["last", "name", /^(apellidos?|ap(ellido)?s? (paterno|materno|completos?)|paterno|materno|(last|family) names?|surnames?|sobrenomes?|nom de famille|nachnamen?|familienname|zuname|cognom[ei])$/],
  ["first", "name", /^(primer nombre|segundo nombre|nombre de pila|(first|given|middle) names?|primeiro nome|prenoms?|vornamen?)$/],
  ["city", "text", /^(ciudad|city|poblacion|localidad|cidade|municipio|ville|stadt|ort|wohnort|citta|comune)$/],
  ["address", "text", /^(direccion|domicilio|address|street address|calle y numero|endereco( completo)?|morada|adresse|adresse postale|anschrift|strasse|straße|indirizzo|via)$/],
  ["company", "text", /^(empresa|compania|company|organizacion|organization|negocio|empresas|entreprise|societe|firma|unternehmen|azienda|societa|ditta)$/],
  ["zip", "zip", /^(c ?p|codigo postal|cod postal|cp fiscal|zip( code)?|postal code|cep|code postal|plz|postleitzahl|cap|codice postale)$/],
  ["rfc", "code", /^(r ?f ?c)( (del? )?\w+)?$/],
  ["curp", "code", /^curp( (del? )?\w+)?$/],
  ["birth", "date", /^(fecha (de )?nac(imiento)?|nacimiento|cumpleanos|birth ?(day|date)|date of birth|data de nascimento|nascimento|aniversario|date de naissance|geburtsdatum|geburtstag|data di nascita|compleanno)$/],
];
/** A title without accents, capitals or marks. */
export const titleKey = (title: string): string => fold(title).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Titles that mean the same share a group. */
export const groupOf = (title: string): string | null => SAME.find(([, , pattern]) => pattern.test(titleKey(title)))?.[0] ?? null;

export const EMAIL = /^[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}$/u;
export const CURP = /^[A-Z][AEIOUX][A-Z]{2}\d{6}[HMX][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z\d]\d$/;
export const RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;
/** Numbers that name something: adding them up or cutting their zeros would be a mistake. */
const LABEL = /\b(id|folio|cuenta|clabe|tarjeta|clave|codigo|code|sku|serie|serial|nss|imss|matricula|referencia|account|card|placa|lote|isbn|upc|ean|cpf|cnpj|rg|conta|cartao|carte|compte|siret|siren|iban|konto|kontonummer|karte|kundennummer|steuernummer|conto|carta|codice|partita)\b/;

/** What a text says as a number, or null. `comma` is true where the comma marks the decimals. */
export function toNumber(text: string, comma = false): Cell {
  let bare = text.trim();
  const minus = /^\(.*\)$/.test(bare) || /^[R$€£\s]*[-−]|[-−]$/.test(bare);
  const percent = /%$/.test(bare);
  const mark = /R\$|[$€£]/.exec(bare)?.[0] ?? "";
  bare = bare.replace(/^\(|\)$|[-−]|R\$|[$€£%]|\b(brl|reais|mxn|usd|eur|m\.?n\.?|pesos|cop|ars|clp|pen)\b\.?|[\s\u00a0\u202f']/gi, "");
  if (comma) bare = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(bare) ? bare.replace(/\./g, "").replace(",", ".") : bare.replace(",", ".");
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(bare)) bare = bare.replace(/,/g, "");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(bare) || bare.replace(/\D/g, "").length > 15) return null;
  const n = Number(bare) * (minus ? -1 : 1);
  if (percent) return { n: n / 100, f: bare.includes(".") ? "0.00%" : "0%" };
  if (mark) return { n, f: mark === "€" ? "#,##0.00 [$€-1]" : `"${mark}"#,##0.00` };
  return n;
}
/** True where the column writes 1.234,50 instead of 1,234.50. */
export function usesComma(cells: Cell[]): boolean {
  let comma = 0;
  let point = 0;
  for (const cell of cells) {
    if (typeof cell !== "string") continue;
    if (/\.\d{3}(,\d+)?\D*$/.test(cell) && /\d,\d{1,2}\D*$|\d\.\d{3}\.\d{3}/.test(cell)) comma += 3;
    else if (/,\d{3}(\.\d+)?\D*$/.test(cell) && /\d\.\d{1,2}\D*$|\d,\d{3},\d{3}/.test(cell)) point += 3;
    else if (/\d,\d{1,2}\D*$/.test(cell)) comma++;
    else if (/\d\.\d{1,2}\D*$/.test(cell)) point++;
  }
  // «1.500» can be read both ways: each language says how it is written there.
  return comma === point ? LANG !== "en" && LANG !== "es" : comma > point;
}

/** What a column holds, by its title and by what is inside. */
export function kindOf(title: string, cells: Cell[]): Kind {
  const sample = cells.filter((cell) => !isBlank(cell)).slice(0, 400);
  const share = (test: (cell: Cell) => boolean) => (sample.length ? sample.filter(test).length / sample.length : 0);
  const text = (cell: Cell) => show(cell).trim();
  const group = SAME.find(([, , pattern]) => pattern.test(titleKey(title)));
  const said = group?.[1];
  if (share((cell) => /\S@\S/.test(text(cell))) > 0.5) return "email";
  if (share(isDate) > 0.5 || share((cell) => typeof cell === "string" && looksLikeDate(cell)) > 0.7) return "date";
  const digits = (cell: Cell) => text(cell).replace(/\D/g, "").length;
  if (said === "phone" && share((cell) => digits(cell) >= 7) > 0.3) return "phone";
  if (said === "email" || said === "date") return sample.length ? "text" : said;
  if (said === "zip") return share((cell) => /^(\d{4,5}(-\d{4})?|\d{5}-?\d{3})$/.test(text(cell))) > 0.7 ? "zip" : "text";
  const codes = share((cell) => typeof cell === "string" && isCode(cell));
  if (codes > 0.6 || (said === "code" && codes > 0.2)) return "code";
  if (said === "name" && share((cell) => typeof cell === "string" && !/\d{3}/.test(cell)) > 0.7) return "name";
  const words = titleKey(title);
  if (!said && !LABEL.test(words) && share((cell) => /^[+(\d][\d\s().+-]*$/.test(text(cell)) && !(isStyled(cell) && formatOf(cell.f).date) && isPhoneLike(text(cell))) > 0.8) return "phone";
  if (share((cell) => typeof cell === "number" || isStyled(cell) || (typeof cell === "string" && !/^0\d/.test(cell.trim()) && (toNumber(cell) ?? toNumber(cell, true)) !== null)) > 0.85 && !LABEL.test(words)) return "number";
  return "text";
}
const isPhoneLike = (text: string) => {
  const digits = text.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 13 && !/^\d+\.\d+$/.test(text) && !/^(\d)\1+$/.test(digits);
};
export const isCode = (text: string): boolean => {
  const bare = text.toUpperCase().replace(/[\s.-]/g, "");
  return CURP.test(bare) || RFC.test(bare);
};
const MONTHS = ["ene|jan|gen", "feb|fev", "mar", "abr|apr|avr", "may|mai|mag", "jun|juin|giu", "jul|juil|lug", "ago|aug|aou", "sep|set", "oct|out|okt|ott", "nov", "dic|dec|dez"].map((names) => new RegExp(`^(${names})`));
export const monthOf = (word: string): number => MONTHS.findIndex((pattern) => pattern.test(fold(word))) + 1;
export const DATE = /^(\d{1,4})\s*[-/. ]\s*(\d{1,2})\s*[-/. ]\s*(\d{1,4})(?:[T\s,]+(\d{1,2}):(\d\d)(?::(\d\d))?\s*([ap])?\.?\s?m?\.?)?\s*$/i;
export const WORDY = /^(?:\p{L}+,?\s+)?(\d{1,2})(?:er|\.|[º°])?(?:\s+de)?[\s/-]*(\p{L}{3,})\.?,?(?:\s+del?)?[\s/-]*(\d{4}|\d\d)$|^(\p{L}{3,})\.?\s+(\d{1,2}),?\s+(\d{4})$/iu;
const looksLikeDate = (text: string) => DATE.test(text.trim()) || !!(WORDY.exec(text.trim()) && monthOf(WORDY.exec(text.trim())![2] ?? WORDY.exec(text.trim())![4]));
