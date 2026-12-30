import { receive } from "./start";

/** Take files from the inputs marked with data-add, from a drop, the clipboard and the home page. */
export function takeFiles(add: (files: File[]) => void): void {
  document.querySelectorAll<HTMLInputElement>("[data-add]").forEach((input) =>
    input.addEventListener("change", () => {
      const files = [...(input.files ?? [])];
      input.value = "";
      if (files.length) add(files);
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
  await saveFile(zip, new Blob([zipSync(inside, { level: 0 }) as BlobPart], { type: "application/zip" }));
}
