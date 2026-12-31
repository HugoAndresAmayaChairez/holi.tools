import type { Kind } from "./cfdi";

/** As they are called in Mexico, whatever the language of the page. */
export const KINDS: Record<Kind, string> = { I: "Factura", E: "Nota de crédito", P: "Complemento de pago", N: "Recibo de nómina", T: "Traslado", R: "Constancia de retenciones" };
