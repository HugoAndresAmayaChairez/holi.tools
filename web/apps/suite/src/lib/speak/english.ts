/** English text the way a person says it: no digits, abbreviations or symbols are left for the voice to guess. */
const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const MONTHS = "January February March April May June July August September October November December".split(" ");
const SCALES: [number, string][] = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"], [100, "hundred"]];

export function cardinal(value: number): string {
  for (const [size, name] of SCALES) if (value >= size) return `${cardinal(Math.floor(value / size))} ${name}${value % size ? ` ${cardinal(value % size)}` : ""}`;
  return value < 20 ? UNITS[value] : TENS[Math.floor(value / 10) - 2] + (value % 10 ? `-${UNITS[value % 10]}` : "");
}
const ODD: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
export const ordinal = (value: number): string =>
  cardinal(value).replace(/[a-z]+$/, (last) => ODD[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`));
/** 1998 is nineteen ninety-eight. */
export function year(value: number): string {
  const [first, last] = [Math.floor(value / 100), value % 100];
  if (value < 1100 || value > 2099 || (value >= 2000 && value < 2010)) return cardinal(value);
  return `${cardinal(first)} ${last ? (last < 10 ? `oh ${UNITS[last]}` : cardinal(last)) : "hundred"}`;
}
const digits = (text: string) => [...text].map((digit) => UNITS[Number(digit)]).join(" ");
const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
function number(text: string): string {
  const [whole, part] = text.replaceAll(",", "").split(".");
  const main = whole.length > 15 || (whole.length > 1 && whole[0] === "0") ? digits(whole) : cardinal(Number(whole));
  return part ? `${main} point ${digits(part)}` : main;
}
const plural = (amount: string, one: string, many = `${one}s`) => (/^0*1$/.test(amount) ? one : many);
const COINS: Record<string, [one: string, many: string, cent: string, cents: string]> = { "$": ["dollar", "dollars", "cent", "cents"], "€": ["euro", "euros", "cent", "cents"], "£": ["pound", "pounds", "penny", "pence"] };
const MEASURES: Record<string, string> = { km: "kilometer", cm: "centimeter", mm: "millimeter", m: "meter", kg: "kilogram", g: "gram", mg: "milligram", ml: "milliliter", mL: "milliliter", L: "liter", GB: "gigabyte", MB: "megabyte", KB: "kilobyte", TB: "terabyte", lb: "pound", lbs: "pound", oz: "ounce", ft: "", in: "", mi: "mile", hr: "hour", hrs: "hour", min: "minute", sec: "second" };
const SHORT: [RegExp, string][] = [
  [/\bDr\./g, "Doctor"], [/\bMr\./g, "Mister"], [/\bMrs\./g, "Missus"], [/\bMs\./g, "Miz"], [/\bProf\./g, "Professor"], [/\bJr\./g, "Junior"], [/\bSr\./g, "Senior"], [/\bSt\.(?=\s+[A-Z][a-z])/g, "Saint"], [/\bSt\./g, "Street"],
  [/\bAve\./g, "Avenue"], [/\bBlvd\./g, "Boulevard"], [/\bRd\./g, "Road"], [/\bNo\.\s?(?=\d)/g, "number "], [/#\s?(?=\d)/g, "number "], [/\be\.\s?g\.,?/gi, "for example,"], [/\bi\.\s?e\.,?/gi, "that is,"], [/\betc\./g, "et cetera."], [/\bvs\.?(?=\s)/g, "versus"], [/\bapprox\./gi, "approximately"],
  [/\bpp\.\s?(?=\d)/g, "pages "], [/\bp\.\s?(?=\d)/g, "page "], [/\b[Ff]ig\.\s?(?=\d)/g, "figure "], [/\b[Vv]ol\.\s?(?=\d)/g, "volume "], [/\bet al\./g, "and others"], [/\bInc\./g, "Incorporated"], [/\bLtd\./g, "Limited"], [/\bCo\.(?=\s)/g, "Company"],
];
const date = (month: number, day: number, full: string) =>
  month && month < 13 && day && day < 32 ? `${MONTHS[month - 1]} ${ordinal(day)}, ${year(Number(full.length === 2 ? `20${full}` : full))}` : null;

export function english(text: string): string {
  text = text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[^\s)"]*[^\s)".,;:!?]|\bwww\.[^\s)"]*[^\s)".,;:!?]/gi, (found) => {
    const said = found.length > 50 && !found.includes("@") ? found.replace(/^(https?:\/\/)?([^/]+).*/i, "$2") : found;
    return said.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "").replace(/[?#].*$/, "").replace(/@/g, " at ").replace(/\./g, " dot ").replace(/_/g, " underscore ").replace(/-/g, " dash ").replace(/\//g, " slash ");
  });
  for (const [short, long] of SHORT) text = text.replace(short, long);
  return text
    .replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, (all, full, month, day) => date(Number(month), Number(day), full) ?? all)
    .replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d\d)(?![\d/])/g, (all, month, day, full) => date(Number(month), Number(day), full) ?? date(Number(day), Number(month), full) ?? all)
    .replace(new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)`, "g"), (_, month, day) => `${month} ${ordinal(Number(day))}`)
    .replace(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])(?:\s*([ap])\.?\s?m\b\.?)?/gi, (all, hour, minute, half) => {
      const said = Number(minute) ? `${cardinal(Number(hour))} ${Number(minute) < 10 ? `oh ${UNITS[Number(minute)]}` : cardinal(Number(minute))}` : `${cardinal(Number(hour))}${half ? "" : " o'clock"}`;
      return said + (half ? ` ${half.toUpperCase()}M` : "") + (/[^.]\s?m\.$/i.test(all) && !/[ap]\.\s?m\.$/i.test(all) ? "." : "");
    })
    .replace(/(?<![\d:])(\d{1,2})\s*([ap])\.?\s?m\b/gi, (_, hour, half) => `${cardinal(Number(hour))} ${half.toUpperCase()}M`)
    .replace(new RegExp(`([$€£])\\s?(${NUMBER})(?:\\s+(thousand|million|billion|trillion))?`, "g"), (_, sign: string, amount: string, scale?: string) => {
      const [one, many, cent, cents] = COINS[sign];
      if (scale) return `${number(amount)} ${scale} ${many}`;
      const [whole, part = ""] = amount.replaceAll(",", "").split(".");
      const small = Number(part.padEnd(2, "0").slice(0, 2));
      return `${cardinal(Number(whole))} ${Number(whole) === 1 ? one : many}${small ? ` and ${cardinal(small)} ${small === 1 ? cent : cents}` : ""}`;
    })
    .replace(new RegExp(`(${NUMBER})\\s?%`, "g"), (_, amount: string) => `${number(amount)} percent`)
    .replace(/(?<![\d+])(?:\+\s?(\d{1,3})[\s-]?)?(\(\d{3}\)\s?\d{3}[\s-]?\d{4}|\d{3}[ -]\d{3}[ -]\d{4})(?!\d)/g, (_, country: string | undefined, phone: string) =>
      [country && `plus ${digits(country)}`, ...(phone.match(/\d+/g) ?? []).map(digits)].filter(Boolean).join(", "))
    .replace(/(\d)\s?°\s?([CF])\b/g, (_, last, scale) => `${last} degrees ${scale === "C" ? "Celsius" : "Fahrenheit"}`)
    .replace(new RegExp(`(${NUMBER})\\s?(km|cm|mm|kg|mg|m[lL]|GB|MB|KB|TB|lbs?|oz|mi|hrs?|min|sec|[mgL])(?![\\w/])`, "g"), (_, amount: string, unit: string) => `${number(amount)} ${plural(amount, MEASURES[unit])}`)
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, (_, value) => ordinal(Number(value)))
    .replace(/(?<![\d/])1\/2(?![\d/])/g, "one half").replace(/(?<![\d/])1\/4(?![\d/])/g, "one quarter").replace(/(?<![\d/])3\/4(?![\d/])/g, "three quarters")
    .replace(/(\d)\s?[-–—]\s?(?=\d)/g, "$1 to ").replace(/(^|[\s(])[-−](?=\d)/g, "$1minus ")
    .replace(/(\p{L})-?(?=\d)/gu, "$1 ").replace(/(\d)(?=\p{L})/gu, "$1 ")
    .replace(/(?<![\d.,])(1[1-9]|20)\d\d(?!\d|[.,]\d)/g, (value) => year(Number(value)))
    .replace(new RegExp(NUMBER, "g"), number)
    .replace(/&/g, " and ").replace(/\+/g, " plus ").replace(/=/g, " equals ").replace(/@/g, " at ").replace(/%/g, " percent ").replace(/[/\\]/g, " ").replace(/°/g, " degrees ");
}
