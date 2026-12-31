import { count, t } from "../lib/i18n";
import { chosen, dropped } from "./folders";
import { receive } from "./start";
import { toast } from "./ui";

/** Take files from the inputs marked with data-add, from a drop, the clipboard and the home page. With `folders`, a dropped folder gives the files inside it; with `hidden`, also the hidden ones. */
export function takeFiles(add: (files: File[]) => void, { folders = false, hidden = false } = {}): void {
  document.querySelectorAll<HTMLInputElement>("[data-add]").forEach((input) =>
    input.addEventListener("change", () => {
      const files = chosen(input, hidden);
      input.value = "";
      if (files.length) add(files);
      else if (input.webkitdirectory) toast(t("Esa carpeta no tiene archivos."));
    }),
  );
  receive(add);
  const app = document.querySelector(".app, .room");
  addEventListener("paste", (event) => {
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length) add(files);
  });
  addEventListener("dragover", (event) => {
    event.preventDefault();
    app?.classList.add("over");
  });
  addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) app?.classList.remove("over");
  });
  addEventListener("drop", (event) => {
    event.preventDefault();
    app?.classList.remove("over");
    if (folders) {
      void dropped(event.dataTransfer, hidden).then(({ files, missed }) => {
        if (files.length) add(files);
        if (missed) toast(count(missed, "No pudimos abrir {0} archivo de la carpeta.", "No pudimos abrir {0} archivos de la carpeta."));
        else if (!files.length) toast(t("Esa carpeta no tiene archivos."));
      });
      return;
    }
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length) add(files);
  });
}

/** One file as it is, or several in a ZIP. */
export async function saveAll(files: { name: string; blob: Blob }[], zip: string): Promise<void> {
  const { saveFile } = await import("../lib/files");
  if (files.length === 1) return saveFile(files[0].name, files[0].blob);
  const { zipSync } = await import("fflate");
  const inside: Record<string, Uint8Array> = {};
  for (const { name, blob } of files) inside[name] = new Uint8Array(await blob.arrayBuffer());
  // Photos, videos and documents are already compressed.
  await saveFile(zip, new Blob([zipSync(inside, { level: 0 }) as BlobPart], { type: "application/zip" }), files);
}
