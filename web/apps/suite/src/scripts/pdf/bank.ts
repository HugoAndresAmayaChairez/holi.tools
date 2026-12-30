import { count, LOCALE, t } from "../../lib/i18n";
import { BANKS, readStatement, type Account, type Movement, type Statement } from "../../lib/pdf/bank";
import { cleanName, outputNames } from "../../lib/pdf/plan";
import { wordsOf } from "../../lib/pdf/view";
import type { Cell, Sheet } from "../../lib/pdf/sheet";
import { $, el, line, toast, work } from "../ui";
import { saveAll } from "../files";
import { app, busy, changed, docs, used, viewOf, type Doc } from "./state";

/** Bank statements as tables: what was read, whether it adds up, and the files for a spreadsheet. */
interface Reading {
  share: number;
  made?: Statement;
  failed?: boolean;
}
const readings = new Map<string, Reading>();
let shown = 0;
export function showDoc(id: number): void {
  shown = id;
  changed();
}
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const money = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const say = (cents: number | null) => (cents === null ? "" : money.format(cents / 100));
const day = (date: string) => (/^\d{4}-/.test(date) ? new Date(`${date}T00:00:00Z`).toLocaleDateString(LOCALE, { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }) : date);

const mine = () => used().filter((doc) => doc.state === "ready" && doc.kind === "pdf");
/** The statement on screen. */
export const bankDoc = (): number | undefined => (mine().find((one) => one.id === shown) ?? mine()[0])?.id;
async function read(doc: Doc) {
  const file = viewOf(doc);
  if (readings.has(file.id)) return;
  const reading: Reading = { share: 0 };
  readings.set(file.id, reading);
  try {
    const pages = await wordsOf(file, doc.pages, (share) => {
      reading.share = share;
      changed();
    });
    reading.made = readStatement(pages);
  } catch (error) {
    console.error(error);
    reading.failed = true;
  }
  changed();
}
const TROUBLE = {
  scan: t("Es un escaneo o una foto, sin texto dentro. Todavía no podemos leer esos. Descarga el PDF original desde la página o la app de tu banco."),
  guessed: t("Es un escaneo, y el texto que trae dentro tiene cantidades mal leídas. Descarga el PDF original desde la página o la app de tu banco."),
  empty: t("Esta cuenta no tuvo movimientos en el periodo: su saldo inicial y final son iguales."),
  coded: t("Este PDF guarda sus letras en clave y no se pueden leer. Le pasa a algunos estados de cuenta."),
  none: t("No encontramos una tabla con fecha, retiros y depósitos. Por ahora no leemos tarjetas de crédito."),
};
function verdict({ check, why, rows }: Account): { state: string; text: string }[] {
  const said: { state: string; text: string }[] = [];
  if (check === "ok") said.push({ state: "ok", text: t("Cuadra: el saldo inicial, los movimientos y el saldo final coinciden al centavo.") });
  const fixed = rows.filter((row) => row.mark === "fixed").length;
  if (check === "unknown" && !fixed) said.push({ state: "wait", text: t("No hay suficientes saldos impresos para comprobarlo. Compáralo con tu PDF.") });
  const bad = rows.filter((row) => row.mark === "bad").length;
  if (bad) said.push({ state: "bad", text: count(bad, "No cuadra: {0} movimiento no coincide con el saldo impreso. Está marcado en la tabla.", "No cuadra: {0} movimientos no coinciden con el saldo impreso. Están marcados en la tabla.") });
  if (why.includes("totals")) said.push({ state: "bad", text: t("La suma no coincide con los totales que imprime el banco. Puede faltar un movimiento.") });
  if (why.includes("closing")) said.push({ state: "bad", text: t("El saldo final no coincide con el que imprime el banco.") });
  if (why.includes("skipped")) said.push({ state: "bad", text: t("Hay cantidades que no supimos a qué movimiento pertenecen, y las dejamos fuera. Revísalo con tu PDF.") });
  if (fixed && check !== "ok") said.push({ state: "wait", text: count(fixed, "Pasamos {0} monto a la otra columna para que siga el saldo impreso. Revísalo con tu PDF.", "Pasamos {0} montos a la otra columna para que sigan el saldo impreso. Revísalos con tu PDF.") });
  else if (fixed) said.push({ state: "ok", text: count(fixed, "Pasamos {0} monto de una columna a la otra porque el saldo lo confirma.", "Pasamos {0} montos de una columna a la otra porque el saldo lo confirma.") });
  return said;
}

/* ---------- on screen ---------- */
const table = $("#ledger");
const facts = $("#bank-facts");
let drawn = "";
export function drawBank(): void {
  if (app.mode !== "bank") return;
  const list = mine();
  list.forEach((doc) => void read(doc));
  const doc = docs.get(bankDoc() ?? 0);
  const reading = doc && readings.get(viewOf(doc).id);
  const ready = list.some((one) => readings.get(viewOf(one).id)?.made?.accounts.length);
  for (const id of ["#to-excel", "#to-csv"]) {
    const button = $<HTMLButtonElement>(id);
    if (!button.dataset.state) button.disabled = busy() || !ready || list.some((one) => { const own = readings.get(viewOf(one).id); return !own?.made && !own?.failed; });
  }
  const key = doc ? `${viewOf(doc).id} ${!!reading?.made} ${!!reading?.failed} ${Math.round((reading?.share ?? 0) * 20)}` : "";
  if (key === drawn) return;
  drawn = key;
  if (!doc || !reading) {
    table.replaceChildren();
    facts.replaceChildren();
    return;
  }
  const { made } = reading;
  if (!made) {
    const text = reading.failed ? t("No pudimos leer este archivo.") : t("Leyendo… {0} %", Math.round(reading.share * 100));
    table.replaceChildren(el("p", { class: "note say" }, text));
    facts.replaceChildren(el("p", { class: "note" }, text));
    return;
  }
  if (made.trouble) {
    table.replaceChildren(el("p", { class: "note say" }, TROUBLE[made.trouble]));
    facts.replaceChildren(...(made.bank ? [el("b", {}, BANKS[made.bank])] : []), check(made.trouble === "empty" ? "wait" : "bad", TROUBLE[made.trouble]));
    return;
  }
  table.replaceChildren(...made.accounts.map((account, at) => tableOf(account, made.accounts.length > 1 ? t("Cuenta {0}", at + 1) : "")));
  table.scrollTop = 0;
  facts.replaceChildren(
    el("div", { class: "bank-name" }, el("b", {}, made.bank ? BANKS[made.bank] : t("Otro banco")), el("span", {}, made.to ? `${day(made.from)} – ${day(made.to)}` : "")),
    ...(made.bank ? [] : [el("p", { class: "note" }, t("No reconocimos el banco, pero sí su tabla de movimientos."))]),
    ...made.accounts.flatMap((account, at) => [
      ...(made.accounts.length > 1 ? [el("b", {}, t("Cuenta {0}", at + 1))] : []),
      el("dl", { class: "sums" }, ...([["Saldo inicial", account.opening], ["Depósitos", account.in], ["Retiros", account.out], ["Saldo final", account.closing]] as const).flatMap(([name, value]) => [el("dt", {}, t(name)), el("dd", {}, value === null ? "–" : say(value))])),
      ...verdict(account).map(({ state, text }) => check(state, text)),
    ]),
  );
}
const PATHS: Record<string, string> = { ok: "M6 12l4 4 8-8", bad: "M12 6v7M12 17v.5", wait: "M8 12h8" };
function check(state: string, text: string): HTMLElement {
  return el("div", { class: "check", "data-state": state }, line(PATHS[state], 22), el("span", {}, text));
}
function tableOf({ rows }: Account, name: string): HTMLElement {
  const head = [t("Fecha"), t("Descripción"), t("Retiro"), t("Depósito"), t("Saldo")];
  const rowOf = (row: Movement) => {
    const made = el("tr", {}, el("td", {}, day(row.date)), el("td", {}, row.text), el("td", {}, say(row.out)), el("td", {}, say(row.in)), el("td", {}, say(row.balance)));
    if (row.mark) {
      made.className = row.mark;
      made.title = row.mark === "bad" ? t("No coincide con el saldo impreso. Página {0} de tu PDF.", row.page) : t("Lo pasamos de columna porque el saldo lo confirma. Página {0} de tu PDF.", row.page);
    }
    return made;
  };
  return el("table", {}, ...(name ? [el("caption", {}, name)] : []), el("thead", {}, el("tr", {}, ...head.map((text) => el("th", { scope: "col" }, text)))), el("tbody", {}, ...rows.map(rowOf)));
}

/* ---------- files ---------- */
function sheetOf(account: Account, name: string): Sheet {
  const marked = account.rows.some((row) => row.mark === "bad");
  const cash = (cents: number | null): Cell => (cents === null ? null : { money: cents });
  return {
    name,
    head: [t("Fecha"), t("Descripción"), t("Retiro"), t("Depósito"), t("Saldo"), ...(marked ? [t("Revisar")] : [])],
    widths: [12, 70, 14, 14, 15, ...(marked ? [24] : [])],
    rows: account.rows.map((row) => [{ date: row.date }, row.text, cash(row.out), cash(row.in), cash(row.balance), ...(marked ? [row.mark === "bad" ? t("No cuadra, página {0}", row.page) : null] : [])]),
  };
}
const found = () =>
  mine().flatMap((doc) => {
    const made = readings.get(viewOf(doc).id)?.made;
    return made?.accounts.length ? [{ doc, made }] : [];
  });
const nameOf = (doc: Doc) => cleanName(doc.name.replace(/\.[^.]+$/, ""), t("estado de cuenta"));
const warn = () => found().some(({ made }) => made.accounts.some((one) => one.check === "bad")) && toast(t("Descargado, pero hay algo que no cuadra. Revísalo."));

const excel = $<HTMLButtonElement>("#to-excel");
excel.addEventListener("click", () => void work(excel, t("Listo"), async () => {
  const { workbook } = await import("../../lib/pdf/sheet");
  const files = found().map(({ doc, made }) => {
    const sheets = made.accounts.map((account, at) => sheetOf(account, made.accounts.length > 1 ? t("Cuenta {0}", at + 1) : t("Movimientos")));
    return { name: `${nameOf(doc)}.xlsx`, blob: new Blob([workbook(sheets) as BlobPart], { type: TYPE }) };
  });
  await saveAll(apart(files), `${t("estados de cuenta")}.zip`);
  app.saved = true;
  warn();
}));
const comma = $<HTMLButtonElement>("#to-csv");
comma.addEventListener("click", () => void work(comma, t("Listo"), async () => {
  const { csv } = await import("../../lib/pdf/sheet");
  const files = found().flatMap(({ doc, made }) => {
    const names = outputNames(nameOf(doc), made.accounts.length);
    return made.accounts.map((account, at) => ({ name: names[at].replace(/\.pdf$/, ".csv"), blob: new Blob([csv(sheetOf(account, ""))], { type: "text/csv" }) }));
  });
  await saveAll(apart(files), `${t("estados de cuenta")}.zip`);
  app.saved = true;
  warn();
}));
for (const button of [excel, comma]) button.addEventListener("settled", changed);
/** Two files with the same name would replace each other inside the ZIP. */
function apart<T extends { name: string }>(files: T[]): T[] {
  const seen = new Map<string, number>();
  return files.map((file) => {
    const times = (seen.get(file.name) ?? 0) + 1;
    seen.set(file.name, times);
    return times === 1 ? file : { ...file, name: file.name.replace(/(\.\w+)$/, ` (${times})$1`) };
  });
}
export const forgetReadings = (): void => {
  for (const id of readings.keys()) if (!docs.has(Number(id.split(".")[0]))) readings.delete(id);
};
