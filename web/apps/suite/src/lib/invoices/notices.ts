import type { Text } from "../i18n";
import type { NoticeId } from "./books";

/** What each notice says. Written so that someone who is not an accountant knows what to do. */
export const NOTICES: Record<NoticeId, Text> = {
  repeated: "Repetida: solo se cuenta una vez.",
  unstamped: "No trae el timbre del SAT, así que no es un comprobante válido.",
  sum: "Sus partidas e impuestos dan {0}, pero el total dice {1}.",
  rate: "Está en {0} y no trae tipo de cambio: no entra en los totales en pesos.",
  replaced: "La sustituye {0}, por eso no se cuenta. Confirma en el SAT que esté cancelada.",
  replacedValid: "La sustituye {0}, pero el SAT la da por vigente: las dos se están contando.",
  cash: "Se pagó en efectivo y pasa de $2,000: normalmente no es deducible.",
  pueOpen: "Dice que se pagó en una sola exhibición, pero no con qué forma de pago.",
  ppdForm: "Se paga después (PPD), pero trae la forma de pago {0} en lugar de 99.",
  noEffect: "Su uso es S01, sin efectos fiscales: normalmente no es deducible.",
  payMissing: "Se paga después (PPD) y no hay ningún complemento de pago entre tus archivos.",
  payGap: "El último pago es la parcialidad {0} y solo hay {1}: faltan complementos de pago o los montos no coinciden.",
  payNoInvoice: "Paga la factura {0}, que no está entre tus archivos.",
  creditMany: "Descuenta de {0} facturas a la vez y no dice cuánto a cada una: revisa sus saldos.",
  stranger: "No la emitió ni la recibió este RFC: no entra en los totales.",
  cancelledPaid: "Paga la factura {0}, que está cancelada.",
  unknownStatus: "No aparece en la lista del SAT que abriste.",
};
