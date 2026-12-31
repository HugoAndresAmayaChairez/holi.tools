import { LANG, t } from "../../lib/i18n";
import { bytes } from "../../lib/image/plan";
import { leave } from "../../lib/pass";
import { linkOf, type Task } from "../../lib/tasks";
import { ArchiveError, Zipper } from "../../lib/zip/ask";
import type { Trouble } from "../../lib/zip/plan";
import { $ } from "../ui";

export const zipper = new Zipper();
export const stopped = (error: unknown): boolean => error instanceof DOMException && error.name === "AbortError";

const WHY: Record<Trouble, string> = {
  password: t("La contraseña no es correcta."),
  missing: t("Falta una parte del archivo. Elige todas las partes juntas."),
  damaged: t("El archivo está dañado o se descargó incompleto. Vuelve a descargarlo."),
  unknown: t("No parece un archivo comprimido, o es de un tipo que no conocemos."),
  space: t("No cabe en el espacio que tiene tu navegador. Libera espacio en el disco o saca menos archivos a la vez."),
  unreadable: t("No pudimos leer un archivo. Tal vez se movió, cambió o no tienes permiso. Elígelo de nuevo."),
  memory: t("No alcanzó la memoria. Cierra otras pestañas o prueba en una computadora."),
};
export function why(error: unknown): string {
  if (!(error instanceof ArchiveError)) return t("Algo falló. Intenta de nuevo.");
  return error.trouble === "missing" && error.missing ? t("Falta la parte «{0}». Elige todas las partes juntas.", error.missing) : WHY[error.trouble];
}

/** Cover the stage while a job runs, with how far it is and a way out. */
export async function busy<T>(title: string, job: (tell: (done: number, total: number | null) => void) => Promise<T>): Promise<T> {
  const cover = $("#busy");
  const bar = $<HTMLProgressElement>("#busy-bar");
  const note = $("#busy-note");
  $("#busy-title").textContent = title;
  bar.removeAttribute("value");
  note.textContent = "";
  cover.dataset.quiet = "yes";
  cover.hidden = false;
  // Quick jobs end before anyone could read this.
  const show = setTimeout(() => delete cover.dataset.quiet, 250);
  try {
    return await job((done, total) => {
      if (total) bar.value = Math.min(1, done / total);
      note.textContent = total ? t("{0} de {1}", bytes(Math.min(done, total)), bytes(total)) : bytes(done);
    });
  } finally {
    clearTimeout(show);
    cover.hidden = true;
  }
}
$("#busy-stop").addEventListener("click", () => zipper.stop());

/** Take files to another tool. In a new tab when it can, so what is open here stays open. */
export async function carry(files: File[], task: Task, keep: boolean): Promise<void> {
  await leave(files);
  const link = linkOf(task, LANG);
  // The new tab copies this tab's note of where the files wait.
  if (keep && window.open(link, "_blank")) sessionStorage.removeItem("holi.pass");
  else location.href = link;
}
