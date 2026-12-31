/** Spanish text the way a person says it: no digits, abbreviations or symbols are left for the voice to guess. */
const UNITS = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve".split(" ");
const TENS = "treinta cuarenta cincuenta sesenta setenta ochenta noventa".split(" ");
const HUNDREDS = "ciento doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos".split(" ");
const MONTHS = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
const ORDINALS = "primero segundo tercero cuarto quinto sexto séptimo octavo noveno décimo".split(" ");
/** How the number ends: alone, or before a masculine or feminine noun. */
type Before = "" | "m" | "f";

function small(value: number, before: Before): string {
  const hundred = Math.floor(value / 100);
  const rest = value % 100;
  if (value === 100) return "cien";
  let words = rest < 30 ? UNITS[rest] : TENS[Math.floor(rest / 10) - 3] + (rest % 10 ? ` y ${UNITS[rest % 10]}` : "");
  if (rest % 10 === 1 && rest !== 11 && before) words = words.replace(/uno$/, before === "f" ? "una" : rest === 21 ? "ún" : "un");
  if (!hundred) return words;
  const head = before === "f" && hundred > 1 ? HUNDREDS[hundred - 1].replace(/os$/, "as") : HUNDREDS[hundred - 1];
  return rest ? `${head} ${words}` : head;
}
export function cardinal(value: number, before: Before = ""): string {
  if (value < 1000) return small(value, before);
  if (value < 1e6) {
    const thousands = Math.floor(value / 1000);
    const rest = value % 1000;
    return [thousands > 1 && small(thousands, before === "f" ? "f" : "m"), "mil", rest && small(rest, before)].filter(Boolean).join(" ");
  }
  const [size, one, many] = value < 1e12 ? [1e6, "un millón", "millones"] : [1e12, "un billón", "billones"];
  const top = Math.floor(value / size);
  const rest = value % size;
  return [top === 1 ? one : `${cardinal(top, "m")} ${many}`, rest && cardinal(rest, before)].filter(Boolean).join(" ");
}
const digits = (text: string) => [...text].map((digit) => UNITS[Number(digit)]).join(" ");
/** Phones and long codes, in pairs, as people read them out. */
const pairs = (text: string): string => {
  const parts = text.length % 2 ? [text.slice(0, 1), ...(text.slice(1).match(/../g) ?? [])] : (text.match(/../g) ?? []);
  return parts.map((part) => (part.length > 1 && part[0] === "0" ? digits(part) : cardinal(Number(part)))).join(", ");
};

/** Feminine by their ending, but not by their article. */
const HIS = new Set("día días problema problemas programa programas sistema sistemas tema temas clima climas idioma idiomas planeta planetas mapa mapas esquema esquemas poema poemas diploma diplomas kilograma gramas".split(" "));
const HERS = new Set("veces noches clases partes calles llaves tardes imágenes órdenes mujeres sesiones secciones canciones opciones acciones habitaciones versiones regiones naciones unidades ciudades universidades actividades propiedades cantidades".split(" "));
function gender(after: string): Before {
  const word = /^\s+([a-záéíóúñü]+)/i.exec(after)?.[1].toLowerCase();
  if (!word) return "";
  if (HIS.has(word)) return "m";
  if (HERS.has(word) || /(a|as|ción|ciones|dad|dades)$/.test(word) && !/^(a|la|las|para|hasta|hacia|contra|nada)$/.test(word)) return "f";
  return /^(y|o|a|de|del|en|al|por|para|con|e|u|la|las|el|los|que|es|son|fue|hasta|contra|se|más|menos)$/.test(word) ? "" : "m";
}

/** 1,250.50 as in Mexico, 1.250,50 as in Spain. Null when it is not one number. */
export function parse(text: string): { whole: string; part: string } | null {
  let match = /^(\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(text);
  if (match) return { whole: match[1].replaceAll(",", ""), part: match[2] ?? "" };
  match = /^(\d{1,3}(?:\.\d{3})+),(\d+)$/.exec(text) ?? /^(\d{1,3}(?:\.\d{3}){2,})()$/.exec(text) ?? /^(\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,](\d+))?$/.exec(text);
  if (match) return { whole: match[1].replace(/\D/g, ""), part: match[2] ?? "" };
  match = /^(\d+)(?:[.,](\d+))?$/.exec(text);
  return match ? { whole: match[1], part: match[2] ?? "" } : null;
}
const NUMBER = String.raw`\d{1,3}(?:[,.\u00a0\u202f ]\d{3})+(?:[.,]\d+)?(?!\d)|\d+(?:[.,]\d+)?`;

function number(text: string, before: Before = ""): string {
  const read = parse(text);
  if (!read) return text.split(/(\d+)/).map((piece) => (/^\d+$/.test(piece) ? number(piece) : piece.replace(/[.,]/g, " punto "))).join(" ");
  const { whole, part } = read;
  if (whole.length > 15 || (whole.length > 1 && whole[0] === "0")) return digits(whole) + (part ? ` punto ${digits(part)}` : "");
  if (!part) return cardinal(Number(whole), before);
  const tail = part.length > 2 || part[0] === "0" ? digits(part) : cardinal(Number(part));
  return `${cardinal(Number(whole))} punto ${tail}`;
}
const isOne = (text: string) => /^0*1$/.test(text);

const COINS: Record<string, [one: string, many: string, before: Before, cent: string]> = {
  "$": ["peso", "pesos", "m", "centavo"], MXN: ["peso", "pesos", "m", "centavo"], "MX$": ["peso", "pesos", "m", "centavo"], USD: ["dólar", "dólares", "m", "centavo"], "US$": ["dólar", "dólares", "m", "centavo"],
  "€": ["euro", "euros", "m", "céntimo"], EUR: ["euro", "euros", "m", "céntimo"], "£": ["libra", "libras", "f", "penique"],
};
function money(coin: string, amount: string, scale = ""): string {
  const [one, many, before, cent] = COINS[coin];
  const read = parse(amount);
  if (!read) return `${number(amount)} ${many}`;
  if (scale) return `${number(amount, "m")} ${scale} de ${many}`;
  const whole = Number(read.whole);
  const cents = Number(read.part.padEnd(2, "0").slice(0, 2));
  const main = `${cardinal(whole, before)}${whole >= 1e6 && whole % 1e6 === 0 ? " de" : ""} ${whole === 1 ? one : many}`;
  return cents ? `${main} con ${cardinal(cents, "m")} ${cents === 1 ? cent : `${cent}s`}` : main;
}

const MEASURES: [RegExp, string, string, Before][] = [
  [/^km\/h$/, "kilómetro por hora", "kilómetros por hora", "m"], [/^m\/s$/, "metro por segundo", "metros por segundo", "m"],
  [/^km²|^km2$/, "kilómetro cuadrado", "kilómetros cuadrados", "m"], [/^m²$|^m2$/, "metro cuadrado", "metros cuadrados", "m"], [/^m³$|^m3$/, "metro cúbico", "metros cúbicos", "m"], [/^cm²$|^cm2$/, "centímetro cuadrado", "centímetros cuadrados", "m"],
  [/^kms?$/, "kilómetro", "kilómetros", "m"], [/^cms?$/, "centímetro", "centímetros", "m"], [/^mm$/, "milímetro", "milímetros", "m"], [/^mts?$|^m$/, "metro", "metros", "m"],
  [/^kgs?$/, "kilo", "kilos", "m"], [/^mg$/, "miligramo", "miligramos", "m"], [/^grs?$|^g$/, "gramo", "gramos", "m"], [/^ml$|^mL$/, "mililitro", "mililitros", "m"], [/^lts?$|^L$|^l$/, "litro", "litros", "m"],
  [/^°\s?C$|^ºC$/, "grado centígrado", "grados centígrados", "m"], [/^°\s?F$|^ºF$/, "grado Fahrenheit", "grados Fahrenheit", "m"], [/^°$/, "grado", "grados", "m"],
  [/^GB$/, "giga", "gigas", "m"], [/^MB$/, "mega", "megas", "m"], [/^KB$|^kB$/, "kilobyte", "kilobytes", "m"], [/^TB$/, "tera", "teras", "m"], [/^kWh$/, "kilovatio hora", "kilovatios hora", "m"], [/^W$/, "vatio", "vatios", "m"],
  [/^hrs?$|^h$/, "hora", "horas", "f"], [/^mins?$/, "minuto", "minutos", "m"], [/^segs?$/, "segundo", "segundos", "m"],
];
const MEASURE = "km\\/h|m\\/s|km[²2]|cm[²2]|m[²2³3]|kms?|cms?|mm|mts?|kgs?|mg|grs?|m[lL]|lts?|[°º]\\s?[CF]|°|GB|MB|KB|kB|TB|kWh|W|hrs?|mins?|segs?|[mgLlh]";

/** Each one only where it cannot be another word. */
const SHORT: [RegExp, string][] = [
  [/\bSres\./g, "señores"], [/\bSrta\./g, "señorita"], [/\bSras?\./g, "señora"], [/\bSr\./g, "señor"], [/\bDra\./g, "doctora"], [/\bDr\./g, "doctor"], [/\bLic\./g, "licenciado"], [/\bIng\./g, "ingeniero"],
  [/\bMtra\./g, "maestra"], [/\bMtro\./g, "maestro"], [/\bProfa?\./g, "profesor"], [/\bArq\./g, "arquitecto"], [/\bGral\./g, "general"], [/\bC\.\s?P\.\s?(?=\d)/g, "código postal "], [/\bC\.\s?P\./g, "contador público"], [/\bD\.\s?R\./g, "derechos reservados"],
  [/\bAv(?:da)?\./gi, "avenida"], [/\bBlvd\./gi, "bulevar"], [/\bCol\.(?=\s+[A-ZÁÉÍÓÚÑ])/g, "colonia"], [/\bCalz\./g, "calzada"], [/\bEdif\./g, "edificio"], [/\b(?:Depto|Dpto)\./gi, "departamento"], [/\bint\.\s?(?=\d)/gi, "interior "], [/\bext\.\s?(?=\d)/gi, "exterior "],
  [/\b[Nn][úu]ms?\.\s?(?=\d)/g, "número "], [/\bN(?:o\.|[°º]\.?)\s?(?=\d)/g, "número "], [/#\s?(?=\d)/g, "número "], [/\b(?:Tel|tel)\./g, "teléfono"], [/\bext\./g, "extensión"], [/\b[Cc]el\./g, "celular"],
  [/\bpágs\./gi, "páginas"], [/\bp(?:ág|\.\s?p)?\.\s?(?=\d)/gi, "página "], [/\bvols?\.\s?(?=\d)/gi, "volumen "], [/\bfigs?\.\s?(?=\d)/gi, "figura "], [/\bcap\.\s?(?=[\dIVX])/gi, "capítulo "], [/\b[Aa]rts?\.\s?(?=\d)/g, "artículo "], [/\bfracc\./gi, "fracción"],
  [/\bp\.\s?ej\./gi, "por ejemplo"], [/\betc\./g, "etcétera."], [/\baprox\./gi, "aproximadamente"], [/\bvs\.?(?=\s)/gi, "contra"], [/\ba\.\s?C\./g, "antes de Cristo"], [/\bd\.\s?C\./g, "después de Cristo"], [/\bEE\.?\s?UU\.?/g, "Estados Unidos"],
  [/\bS\.\s?A\.\s?de\s?C\.\s?V\./g, "sociedad anónima de capital variable"], [/\bS\.\s?A\./g, "sociedad anónima"], [/\bCd\.(?=\s)/g, "ciudad"], [/\bSto\./g, "santo"], [/\bSta\./g, "santa"], [/\bet al\./g, "y otros"],
  [/\bene\.(?=\s+(?:de\s+)?\d{4})/gi, "enero"], [/\bfeb\.(?=\s+(?:de\s+)?\d{4})/gi, "febrero"], [/\bsept?\.(?=\s+(?:de\s+)?\d{4})/gi, "septiembre"], [/\boct\.(?=\s+(?:de\s+)?\d{4})/gi, "octubre"], [/\bnov\.(?=\s+(?:de\s+)?\d{4})/gi, "noviembre"], [/\bdic\.(?=\s+(?:de\s+)?\d{4})/gi, "diciembre"],
];

const ROMAN = "(?=[IVXLC])(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})";
const roman = (text: string): number => {
  const worth: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  return [...text].reduce((sum, letter, at) => sum + (worth[letter] < (worth[text[at + 1]] ?? 0) ? -worth[letter] : worth[letter]), 0);
};
const QUEENS = /^(Isabel|Catalina|María|Juana|Margarita|Cristina|Ana|Leonor|Beatriz|Guillermina|Victoria)$/;
const KINGS = /^(Juan|Pablo|Pedro|Pío|Benedicto|Francisco|Luis|Carlos|Felipe|Fernando|Alfonso|Enrique|Jorge|Eduardo|Ricardo|Guillermo|Napoleón|Gregorio|León|Clemente|Inocencio|Alejandro|Nicolás|Ramsés|Jacobo|Federico|Moctezuma|Tutmosis|Urbano|Sixto|Julio|Augusto|Ptolomeo|Darío|Leopoldo|Alberto|Harald|Gustavo|Olaf|Otón|Bonifacio|Celestino|Adriano)$/;

const LETTERS: Record<string, string> = { A: "a", B: "be", C: "ce", D: "de", E: "e", F: "efe", G: "ge", H: "hache", I: "i", J: "jota", K: "ka", L: "ele", M: "eme", N: "ene", Ñ: "eñe", O: "o", P: "pe", Q: "cu", R: "erre", S: "ese", T: "te", U: "u", V: "ve", W: "doble u", X: "equis", Y: "ye", Z: "zeta" };
export const spell = (word: string) => [...word].map((letter) => LETTERS[letter] ?? letter).join(" ");
const SPELLED = new Set(["CEO", "IA", "IP", "USB", "UE", "API", "ADN", "ARN", "IES", "USA", "URL", "OMS", "OEA", "FAQ", "ID", "AC", "SA", "CEDH", "INPC", "ISR", "IEPS"]);
const SAID: Record<string, string> = { IMSS: "ims", ISSSTE: "isste", INAPAM: "inapam", FOVISSSTE: "fovisste", PYMES: "pymes", PYME: "pyme", EUA: "Estados Unidos", EU: "Estados Unidos", CDMX: "Ciudad de México", UNAM: "unam", WWW: "triple doble u", OK: "oquéi", COVID: "covid", HRS: "horas" };
/** Said one way and written another. */
const NAMES: [RegExp, string][] = [[/\bXimena\b/g, "Jimena"], [/\bXavier\b/g, "Javier"], [/\bXochi/g, "Sochi"], [/\bWhatsApp\b/gi, "guatsap"], [/\bYouTube\b/gi, "yutub"], [/\be-?mail\b/gi, "imeil"]];

const clock = (hour: number, minute: number): string => {
  const hours = cardinal(hour, "f");
  return minute ? `${hours} ${minute < 10 ? `cero ${cardinal(minute)}` : cardinal(minute)}` : hour === 1 ? "una" : hours;
};
const address = (text: string): string =>
  text.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "").replace(/[?#].*$/, "")
    .replace(/@/g, " arroba ").replace(/\./g, " punto ").replace(/_/g, " guion bajo ").replace(/-/g, " guion ").replace(/\//g, " diagonal ");

export function spanish(text: string): string {
  const NOT = "(?<![\\d.,])";
  text = text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[^\s)»"]*[^\s)»".,;:!?]|\bwww\.[^\s)»"]*[^\s)»".,;:!?]/gi, (found) => {
      // Nobody wants to hear every character of a long address.
      const said = found.length > 50 && !found.includes("@") ? found.replace(/^(https?:\/\/)?([^/]+).*/i, "$2") : found;
      return address(said);
    });
  for (const [short, long] of SHORT) text = text.replace(short, long);
  text = text
    .replace(new RegExp(`\\b(siglos?|cap[íi]tulos?|tomos?|t[íi]tulos?|art[íi]culos?|fracci[óo]n|fracciones|vol[úu]men(?:es)?|partes?|anexos?|fases?|actos?|secci[óo]n|libros?|nivel|grado|tema|unidad|etapa|cl[áa]usulas?|guerra mundial)(\\s+)(${ROMAN})\\b`, "gi"), (all, noun: string, gap: string, letters: string) =>
      letters && letters === letters.toUpperCase() ? `${noun}${gap}${cardinal(roman(letters))}` : all)
    .replace(new RegExp(`\\b([A-ZÁÉÍÓÚÑ][a-záéíóúñü]+)\\s+(${ROMAN})\\b`, "g"), (all, name: string, letters: string) => {
      if (!letters || !(KINGS.test(name) || QUEENS.test(name))) return all;
      const value = roman(letters);
      const word = value <= 10 ? ORDINALS[value - 1] : cardinal(value);
      return `${name} ${QUEENS.test(name) && value <= 10 ? word.replace(/o$/, "a") : word}`;
    })
    .replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (all, year, month, day) => date(Number(day), Number(month), year) ?? all)
    .replace(/(?<![\d/])(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d\d)(?![\d/])/g, (all, first, _, second, year) => date(Number(first), Number(second), year) ?? date(Number(second), Number(first), year) ?? all)
    .replace(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d:])(?:\s*(a\.?\s?m\b\.?|p\.?\s?m\b\.?|hrs?\b\.?|h\b\.?|horas\b))?/gi, (all, hour, minute, mark = "") => {
      const end = /\.$/.test(all) && !/^[ap]\.\s?m\.$/i.test(mark) ? "." : "";
      const said = /^a/i.test(mark) ? " a eme" : /^p/i.test(mark) ? " pe eme" : mark ? " horas" : "";
      return clock(Number(hour), Number(minute)) + said + end;
    })
    .replace(/(?<![\d:])(\d{1,2})\s*([ap])\.?\s?m\b(\.(?!\s*$))?/gi, (_, hour, half) => `${cardinal(Number(hour), "f")} ${half.toLowerCase()} eme`.replace(" p eme", " pe eme"))
    .replace(new RegExp(`(MX\\$|US\\$|[$€£])\\s?(${NUMBER})(?:\\s+(mil(?:lones|l[óo]n)?|billones|bill[óo]n))?(?:\\s*(?:de\\s+)?(?:pesos|d[óo]lares|euros|libras))?(?:\\s*(MXN|USD|EUR|M\\.?\\s?N\\b\\.?))?(?:\\s+(pesos|d[óo]lares|euros))?`, "g"), (all, sign: string, amount: string, scale = "", code = "") => {
      const coin = /USD/.test(code) || /d[óo]lares/.test(all) ? "USD" : code === "EUR" ? "EUR" : sign;
      if (scale === "mil") return `${number(amount, "m")} mil ${COINS[coin][1]}`;
      return money(coin, amount, scale);
    })
    .replace(new RegExp(`${NOT}(${NUMBER})\\s?(€|£|MXN\\b|USD\\b|EUR\\b)`, "g"), (_, amount: string, coin: string) => money(coin, amount))
    .replace(new RegExp(`${NOT}([-−]?)(${NUMBER})\\s?%`, "g"), (_, minus: string, amount: string) => `${minus && "menos "}${number(amount)} por ciento`)
    .replace(/(?<![\d+])(?:\+\s?(\d{1,3})[\s-]?)?(\(\d{2,3}\)\s?\d{3,4}[\s-]?\d{4}|\d{2,3}[ -]\d{3,4}[ -]\d{4}|\d{2}(?:[ -]\d{2}){4})(?![\d.,]\d|\d)/g, (_, country: string | undefined, phone: string) =>
      [country && `más ${cardinal(Number(country))}`, ...(phone.match(/\d+/g) ?? []).map(pairs)].filter(Boolean).join(", "))
    .replace(new RegExp(`${NOT}([-−]?)(${NUMBER})\\s?(${MEASURE})(?![\\wáéíóúñ²³/])`, "g"), (all, minus: string, amount: string, unit: string) => {
      const found = MEASURES.find(([kind]) => kind.test(unit));
      return found ? `${minus && "menos "}${number(amount, found[3])} ${isOne(amount) ? found[1] : found[2]}` : all;
    })
    .replace(/\b(\d{1,2})(?:er|\.er)\b/g, (all, value) => (Number(value) <= 3 ? { 1: "primer", 3: "tercer" }[Number(value)] ?? all : all))
    .replace(/\b(\d{1,2})(?:\.?([ºª°])|(ro|do|to|ta|ra|da|vo|va|mo|ma|no|na)\b)/g, (all, value, mark = "", letters = "") => {
      const word = ORDINALS[Number(value) - 1];
      if (!word) return cardinal(Number(value));
      return mark === "ª" || letters.endsWith("a") ? word.replace(/o$/, "a") : word;
    })
    .replace(/(?<![\d/])([1-9])\/([2348])(?![\d/])/g, (all, top, bottom) => {
      const [one, many] = { 2: ["medio", "medios"], 3: ["tercio", "tercios"], 4: ["cuarto", "cuartos"], 8: ["octavo", "octavos"] }[bottom as "2" | "3" | "4" | "8"];
      return Number(top) < Number(bottom) ? `${top === "1" ? "un" : cardinal(Number(top))} ${top === "1" ? one : many}` : all;
    })
    .replace(/(\d)\s?[-–—]\s?(?=\d)/g, "$1 a ")
    .replace(/(^|[\s(])[-−](?=\d)/g, "$1menos ")
    // A letter glued to a number is a name such as A4 or T-MEC2.
    .replace(/(\p{L})-?(?=\d)/gu, "$1 ").replace(/(\d)(?=\p{L})/gu, "$1 ")
    .replace(new RegExp(NUMBER, "g"), (amount: string, at: number, all: string) => {
      // "Las 200, 300 o 400": spaces and commas only join groups of three.
      return number(amount, gender(all.slice(at + amount.length)));
    })
    .replace(/(?<![\p{L}\d])(\p{Lu}{2,})(?![\p{L}\d])/gu, (word) => SAID[word] ?? (SPELLED.has(word) || (word.length <= 5 && !/[AEIOUÁÉÍÓÚ]/.test(word)) ? spell(word) : word.toLowerCase()))
    .replace(/&/g, " y ").replace(/\+/g, " más ").replace(/=/g, " igual a ").replace(/@/g, " arroba ").replace(/%/g, " por ciento ").replace(/[/\\]/g, " ").replace(/[°º]/g, " grados ");
  for (const [written, said] of NAMES) text = text.replace(written, said);
  return text;
}
function date(day: number, month: number, year: string): string | null {
  if (!day || day > 31 || !month || month > 12) return null;
  const full = Number(year.length === 2 ? (Number(year) < 50 ? `20${year}` : `19${year}`) : year);
  return `${day === 1 ? "primero" : cardinal(day)} de ${MONTHS[month - 1]} de ${cardinal(full)}`;
}

/** The voices learned the z of Spain. Written as an s, they speak as in Latin America. */
export const latin = (text: string): string =>
  text
    .replace(/zz/g, "ts").replace(/s[cz](?=[eiéí])/gi, "s").replace(/xc(?=[eiéí])/gi, "cs")
    .replace(/c(?=[eiéí])/g, "s").replace(/C(?=[eiéíEIÉÍ])/g, "S").replace(/z/g, "s").replace(/Z/g, "S");
