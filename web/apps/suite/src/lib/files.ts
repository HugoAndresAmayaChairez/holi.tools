import { t } from "./i18n";
/** Hand a finished file to the person. A host page may replace how it is saved. */
export const SAVED = "holi-saved";
export type Saver = (name: string, blob: Blob) => Promise<void> | void;

declare global {
  interface Window {
    holiSave?: Saver;
  }
}

/** `inside` are the files a ZIP carries, to offer what can be done next with them. */
export async function saveFile(name: string, blob: Blob, inside: { name: string; blob: Blob }[] = [{ name, blob }]): Promise<void> {
  if (window.holiSave) return window.holiSave(name, blob);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  dispatchEvent(new CustomEvent<File[]>(SAVED, { detail: inside.map((file) => new File([file.blob], file.name, { type: file.blob.type })) }));
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** A name every desktop system accepts. */
export function fileName(text: string, fallback = t("codigo-qr")): string {
  const clean = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w.-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60);
  return clean || fallback;
}
