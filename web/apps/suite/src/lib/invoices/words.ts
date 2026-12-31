const ONES = " UN DOS TRES CUATRO CINCO SEIS SIETE OCHO NUEVE DIEZ ONCE DOCE TRECE CATORCE QUINCE DIECISÉIS DIECISIETE DIECIOCHO DIECINUEVE VEINTE VEINTIÚN VEINTIDÓS VEINTITRÉS VEINTICUATRO VEINTICINCO VEINTISÉIS VEINTISIETE VEINTIOCHO VEINTINUEVE".split(" ");
const TENS = "   TREINTA CUARENTA CINCUENTA SESENTA SETENTA OCHENTA NOVENTA".split(" ");
const HUNDREDS = " CIENTO DOSCIENTOS TRESCIENTOS CUATROCIENTOS QUINIENTOS SEISCIENTOS SETECIENTOS OCHOCIENTOS NOVECIENTOS".split(" ");

function small(value: number): string {
  if (value === 100) return "CIEN";
  const rest = value % 100;
  const low = rest < 30 ? ONES[rest] : [TENS[Math.floor(rest / 10)], ONES[rest % 10]].filter(Boolean).join(" Y ");
  return [HUNDREDS[Math.floor(value / 100)], low].filter(Boolean).join(" ");
}
function thousands(value: number): string {
  const [many, rest] = [Math.floor(value / 1000), value % 1000];
  return [many === 1 ? "MIL" : many ? `${small(many)} MIL` : "", small(rest)].filter(Boolean).join(" ");
}
/** The amount in words, as Mexican invoices print it. */
export function inWords(cents: number, currency: string): string {
  const whole = Math.floor(Math.abs(cents) / 100);
  const [millions, rest] = [Math.floor(whole / 1_000_000), whole % 1_000_000];
  const amount = [millions ? `${thousands(millions)} ${millions === 1 ? "MILLÓN" : "MILLONES"}` : "", thousands(rest)].filter(Boolean).join(" ") || "CERO";
  const [one, many, mark] = ({ MXN: ["PESO", "PESOS", "M.N."], USD: ["DÓLAR", "DÓLARES", "USD"], EUR: ["EURO", "EUROS", "EUR"] })[currency] ?? ["", "", currency];
  const unit = one && `${millions && !rest ? "DE " : ""}${whole === 1 ? one : many}`;
  return [amount, unit, `${String(Math.abs(cents) % 100).padStart(2, "0")}/100`, mark].filter(Boolean).join(" ");
}
