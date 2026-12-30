export const QR_TABS: [href: string, name: string][] = [
  ["/qr/", "Crear"],
  ["/qr/codigos/", "Mis códigos"],
  ["/qr/lote/", "Lote"],
  ["/qr/leer/", "Leer"],
];
/** Where one page leaves the code that the next one should open. */
export const OPEN_KEY = "holi.qr.open";
export const DRAFT_KEY = "holi.qr.draft";
export const FONT_URL = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/fonts/unbounded-800.ttf`;
