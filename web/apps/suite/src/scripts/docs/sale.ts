import { cookSale, CURRENCIES, following, isBlankSale, moneyOf, newItem, nextFolio, readSale, reviewSale, sampleSale, SALE_FONTS, sumsOf, turnInto, type Currency, type Item, type Sale, type SaleHint, type SaleKind, type SalePaper, type Tax } from "../../lib/docs/sale";
import { newId } from "../../lib/docs/resume";
import { keep, shaped } from "../../lib/docs/store";
import { LANG, t, type Text } from "../../lib/i18n";
import { pathOf } from "../../lib/site";
import { startWith } from "../start";
import { $, bindSeg, bindToggle, el, line, toast } from "../ui";
import { Desk } from "./desk";
import { field, grip, icon, ICONS, moveIn, select } from "./fields";
import { bindColors, bindRange, bindTiles, shrink } from "./look";

const kind = $("#app").dataset.kind as SaleKind;
const FORM = $("#form");
/** Today where the person is, not in Greenwich. */
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

const WORDS = {
  quote: { new: "Nueva cotización", all: "Mis cotizaciones", gone: "Cotización borrada" },
  receipt: { new: "Nuevo recibo", all: "Mis recibos", gone: "Recibo borrado" },
  note: { new: "Nueva nota de venta", all: "Mis notas de venta", gone: "Nota de venta borrada" },
} as const;
const desk: Desk<Sale> = new Desk<Sale>({
  shelf: "sales",
  mine: (value) => value.kind === kind,
  // The business is the same in every kind of document, so any of them helps to start.
  fresh: (before): Sale => following(kind, before ?? desk.all[0], LANG === "en" ? "en" : "es", today()),
  copy: (value) => ({ ...structuredClone(value), id: newId(), at: Date.now(), folio: nextFolio(value.folio), date: today() }),
  isBlank: isBlankSale,
  example: (value) => ({ ...structuredClone(value), ...sampleSale(kind, value.lang, today()) }),
  nameOf: ({ folio, to }) => (to.name.trim() ? [folio, to.name].map((part) => part.trim()).filter(Boolean).join(", ") : folio.trim() && t("Folio {0}", folio.trim())),
  file: (value) => [cookSale(value, false).title, value.folio, value.to.name].filter((part) => part.trim()).join(" "),
  job: async (value, preview) => ({
    design: "sale",
    fonts: SALE_FONTS[value.look.design],
    data: cookSale(value, preview),
    pictures: value.logo ? [{ name: "logo.png", blob: value.logo }] : [],
    fit: false,
  }),
  read: (found) => readSale(found, shaped),
  show,
  drawn: (value) => {
    drawReview(value);
    drawSums(value);
    const turn = document.querySelector<HTMLElement>("#turn");
    if (turn) turn.hidden = isBlankSale(value);
  },
  picture: (file) => void addLogo(file),
  words: WORDS[kind],
});
const { changed, rebuilt } = desk;

/* ---------- the form ---------- */
const block = (title: Text, ...body: (Node | null | false)[]) => el("section", { class: "card flat" }, el("h2", {}, t(title)), el("div", { class: "card-in" }, ...body));

function show(sale: Sale): void {
  const scroll = FORM.closest(".panel")!.scrollTop;
  const active = document.activeElement?.closest<HTMLElement>("[data-key]")?.dataset.key;
  FORM.replaceChildren(business(sale), customer(sale), ...(kind === "receipt" ? [payment(sale)] : [items(sale)]), terms(sale));
  FORM.closest(".panel")!.scrollTop = scroll;
  if (active) FORM.querySelector<HTMLElement>(`[data-key="${CSS.escape(active)}"] .grip`)?.focus({ preventScroll: true });
  tiles(sale.look.design);
  colors(sale.look.color);
  paper.set(sale.look.paper);
  size(sale.look.size);
  language.set(sale.lang);
  sign(sale.sign);
  drawSums(sale);
}
let foldBusiness: boolean | null = null;
function business(sale: Sale): HTMLElement {
  const { from } = sale;
  const input = el("input", { type: "file", accept: "image/*,.heic,.heif", "aria-label": t("Agregar logo"), onchange: () => input.files?.[0] && void addLogo(input.files[0]) });
  const picture = sale.logo && el("img", { alt: t("Tu logo"), src: URL.createObjectURL(sale.logo), onload: (event: Event) => URL.revokeObjectURL((event.target as HTMLImageElement).src) });
  // Once it is filled in, it stays folded: it is the same every time.
  foldBusiness ??= !!from.name.trim();
  const made = el("details", { class: "card", open: !foldBusiness, ontoggle: () => (foldBusiness = !made.open) },
    el("summary", {}, line(ICONS.turn, 18), el("b", {}, from.name.trim() || t("Tu negocio"))),
    el("div", { class: "card-in" },
      el("div", { class: `photo${picture ? " logo" : ""}`, "data-at": "logo" }, picture, el("label", { class: "quiet small" }, t(picture ? "Cambiar logo" : "Agregar logo"), input),
        picture && icon(t("Quitar logo"), ICONS.trash, () => { delete sale.logo; rebuilt(); })),
      el("div", { class: "pair" },
        field("Nombre o negocio", from, "name", (key) => { changed(key); $("summary b", made).textContent = from.name.trim() || t("Tu negocio"); }, { at: "from-name", wide: true, complete: "organization" }),
        field("Teléfono", from, "phone", changed, { at: "from-phone", type: "tel", complete: "tel" }),
        field("Correo", from, "email", changed, { at: "from-email", type: "email", complete: "email" }),
        field("RFC", from, "tax", changed, { at: "from-tax", hint: "Opcional" }),
        field("Sitio web", from, "web", changed, { at: "from-web", hint: "Opcional" }),
        field("Dirección", from, "address", changed, { at: "from-address", wide: true, lines: 1, hint: "Opcional" })),
      el("p", { class: "note" }, t("La próxima vez ya estará lleno."))));
  return made;
}
const customer = (sale: Sale) => block(kind === "receipt" ? "¿Quién te pagó?" : "Cliente",
  el("div", { class: "pair" },
    field("Nombre", sale.to, "name", changed, { at: "to-name", wide: true }),
    field("Teléfono", sale.to, "phone", changed, { at: "to-phone", type: "tel", hint: "Opcional" }),
    field("Correo", sale.to, "email", changed, { at: "to-email", type: "email", hint: "Opcional" }),
    field("Dirección u otros datos", sale.to, "address", changed, { at: "to-address", wide: true, lines: 1, hint: "Opcional" })));

const taxes = (sale: Sale): HTMLElement => {
  const options: [Tax, Text][] = kind === "receipt" ? [["none", "Sin desglosar"], ["in", "IVA incluido"]] : [["none", "Sin IVA"], ["add", "Sumar IVA"], ["in", "IVA incluido"]];
  return el("div", { class: "pair" },
    el("label", { class: "field" }, t("Impuesto"), select(t("Impuesto"), sale.tax, options.map(([id, name]) => [id, t(name)]), (value) => { sale.tax = value as Tax; rebuilt(); })),
    sale.tax !== "none" ? field("Tasa (%)", sale, "rate", changed, { mode: "decimal", at: "rate" }) : null,
    kind !== "receipt" ? field("Descuento (%)", sale, "discount", changed, { mode: "decimal", at: "discount", hint: "0" }) : null,
    el("label", { class: "field" }, t("Moneda"), select(t("Moneda"), sale.currency, CURRENCIES.map((id) => [id, id]), (value) => { sale.currency = value as Currency; changed(); })));
};
function items(sale: Sale): HTMLElement {
  return block("Conceptos",
    el("div", { class: "items", "data-at": "items" }, ...sale.items.map((item) => itemRow(sale, item))),
    el("button", { type: "button", class: "quiet add", onclick: () => addItem(sale) }, line(ICONS.plus, 18), t("Agregar concepto")),
    taxes(sale),
    el("output", { class: "sums", id: "sums" }));
}
function addItem(sale: Sale): void {
  const item = newItem();
  sale.items.push(item);
  rebuilt();
  desk.find(`i-${item.id}`);
}
function itemRow(sale: Sale, item: Item): HTMLElement {
  const name = () => item.text.split("\n")[0].trim() || t("Concepto");
  const row = el("div", { class: "item", "data-key": item.id, "data-line": item.id },
    field("Concepto", item, "text", changed, { lines: 1, at: `i-${item.id}`, wide: true, hint: "Qué vendes. La segunda línea sale más pequeña." }),
    field("Cantidad", item, "amount", changed, { mode: "decimal", at: `i-${item.id}-amount` }),
    field("Unidad", item, "unit", changed, { at: `i-${item.id}-unit`, hint: "pza" }),
    field("Precio", item, "price", changed, { mode: "decimal", at: `i-${item.id}-price`, hint: "0.00" }),
    el("div", { class: "item-end" }, el("b", { class: "sum" }),
      icon(t("Quitar {0}", name()), ICONS.trash, () => {
        sale.items.splice(sale.items.indexOf(item), 1);
        if (!sale.items.length) sale.items.push(newItem());
        rebuilt();
        toast(t("Quitado"), { name: t("Deshacer"), run: () => $<HTMLButtonElement>("#undo").click() });
      })));
  // Enter in the price goes on to the next one, like a spreadsheet.
  $<HTMLInputElement>(`[data-at="i-${item.id}-price"]`, row).addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const next = sale.items[sale.items.indexOf(item) + 1];
    if (next) desk.find(`i-${next.id}`);
    else addItem(sale);
  });
  $(".item-end", row).append(grip(t("Mover {0}. Arrastra o usa las flechas.", name()), row, (from, to) => { moveIn(sale.items, from, to); rebuilt(); }));
  return row;
}
const payment = (sale: Sale) => block("Pago",
  el("div", { class: "pair" },
    field("Cantidad recibida", sale, "paid", changed, { mode: "decimal", at: "paid", hint: "0.00" }),
    field("Forma de pago", sale, "method", changed, { at: "method", list: "methods" }),
    field("Por concepto de", sale, "concept", changed, { at: "concept", lines: 2, wide: true, hint: "Renta de enero, anticipo del pedido 42…" })),
  taxes(sale), el("output", { class: "sums", id: "sums" }), methods());
const methods = () => el("datalist", { id: "methods" }, ...(["Efectivo", "Transferencia", "Tarjeta", "Cheque"] as const).map((one) => el("option", { value: t(one) })));
const terms = (sale: Sale) => block("Folio y condiciones",
  el("div", { class: "pair" },
    field("Folio", sale, "folio", changed, { at: "folio" }),
    field("Fecha", sale, "date", changed, { at: "date", type: "date" }),
    kind === "quote" ? field("Válida hasta", sale, "until", changed, { at: "until", type: "date" }) : null,
    kind === "note" ? field("Forma de pago", sale, "method", changed, { at: "method", list: "methods" }) : null,
    field("Notas", sale, "notes", changed, { at: "notes", lines: 2, wide: true, hint: kind === "quote" ? "Tiempo de entrega, anticipo, garantía…" : "Opcional" }),
    kind !== "receipt" ? field("Datos para el pago", sale, "bank", changed, { at: "bank", lines: 2, wide: true, hint: "Banco, CLABE y a nombre de quién" }) : null),
  kind === "note" && methods());

async function addLogo(file: File): Promise<void> {
  try {
    desk.now.logo = await shrink(file, 900, "image/png");
    foldBusiness = false;
    rebuilt();
  } catch (error) {
    console.error(error);
    toast(t("No pudimos abrir esa imagen."));
  }
}
function drawSums(sale: Sale): void {
  const sums = sumsOf(sale);
  const money = (value: number) => moneyOf(value, sale);
  sale.items.forEach((item, at) => {
    const box = FORM.querySelector(`[data-line="${CSS.escape(item.id)}"] .sum`);
    if (box) box.textContent = money(sums.lines[at] ?? 0);
  });
  const row = (name: string, value: string, big = false) => el(big ? "b" : "span", {}, el("span", {}, name), el("span", {}, value));
  FORM.querySelector("#sums")?.replaceChildren(
    ...(sums.discount ? [row(t("Descuento"), `– ${money(sums.discount)}`)] : []),
    ...(sale.tax !== "none" ? [row(t("Subtotal"), money(sums.net)), row("IVA", money(sums.tax))] : []),
    row(t("Total"), `${money(sums.total)} ${sale.currency}`, true));
}

/* ---------- what is missing ---------- */
const HINTS: Record<SaleHint, Text> = {
  from: "Falta el nombre de tu negocio", to: "Falta a quién va dirigido", folio: "Falta el folio", price: "Falta el precio de {0}", number: "«{0}» no es un número",
  paid: "Falta la cantidad recibida", concept: "Falta el concepto", letters: "Estas letras no están en la tipografía: {0}",
};
function drawReview(sale: Sale): void {
  const blank = isBlankSale(sale);
  $("#review-box").hidden = blank;
  if (blank) return;
  const found = reviewSale(sale);
  $("#review").replaceChildren(...(found.length
    ? found.slice(0, 6).map(({ hint, at, about }) => {
        const text = hint === "price" && !about ? t("Agrega un concepto con su precio") : t(HINTS[hint], about ?? "");
        return at ? el("button", { type: "button", class: "hint", onclick: () => desk.find(at) }, el("i"), text) : el("p", { class: "hint" }, el("i"), text);
      })
    : [el("p", { class: "hint good" }, line("M6 12.500l4 4 8-9", 16), t("No falta nada."))]));
}

/* ---------- the look ---------- */
const change = (edit: (sale: Sale) => void, key = "") => {
  edit(desk.now);
  changed(key);
};
const tiles = bindTiles("designs", (value) => change(({ look }) => (look.design = value as Sale["look"]["design"])));
const colors = bindColors((color, key) => change(({ look }) => (look.color = color), key));
const paper = bindSeg("paper", (value) => change(({ look }) => (look.paper = value as SalePaper)));
const size = bindRange("size", (value) => t("{0} pt", value), (value) => change(({ look }) => (look.size = value), "size"));
const language = bindSeg("lang", (value) => change((sale) => (sale.lang = value as Sale["lang"])));
const sign = bindToggle("sign", (on) => change((sale) => (sale.sign = on)));

document.querySelectorAll<HTMLButtonElement>("#turn button").forEach((button) => button.addEventListener("click", async () => {
  const to = button.value as SaleKind;
  await desk.flush();
  const before = desk.all.find((one) => one.kind === to);
  const made = turnInto(to, desk.now, before ? nextFolio(before.folio) : "1", today());
  try {
    await keep("sales", made);
    location.href = `${pathOf(to === "note" ? "salesNote" : "receipt", LANG)}#${made.id}`;
  } catch (error) {
    console.error(error);
    toast(t("Este navegador no deja guardar, así que no se puede pasar."));
  }
}));

let wanted = "";
startWith((what) => (wanted = what));
void desk.start(wanted);
