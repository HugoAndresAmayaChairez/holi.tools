/** Files that came inside a folder, with the folders they were in. */
const places = new WeakMap<File, string>();

/** "Viaje/2024/foto.jpg" for a file inside a folder, or just its name. */
export const pathOf = (file: File): string => places.get(file) ?? (file.webkitRelativePath || file.name);

/** Notes that systems leave in folders on their own, never chosen by anyone. */
const isJunk = (path: string): boolean => /(^|\/)(\.[^/]*|__MACOSX|Thumbs\.db|desktop\.ini)(\/|$)/i.test(path);

/** Only what the system leaves by itself; a hidden file such as ".env" can be someone's work. */
const isLitter = (path: string): boolean => /(^|\/)(\.DS_Store|\._[^/]*|__MACOSX|Thumbs\.db|desktop\.ini)(\/|$)/i.test(path);

/** What an input with a folder gives, without the notes of the system. With `hidden`, the other hidden files stay. */
export const chosen = (input: HTMLInputElement, hidden = false): File[] => {
  const files = [...(input.files ?? [])];
  const skip = hidden ? isLitter : isJunk;
  return input.webkitdirectory ? files.filter((file) => !skip(file.webkitRelativePath)).sort(byPath) : files;
};
const order = new Intl.Collator(undefined, { numeric: true });
const byPath = (a: File, b: File) => order.compare(pathOf(a), pathOf(b));

/** Every file in a drop, also those inside folders. Must be called while the drop is being handled. */
export async function dropped(data: DataTransfer | null, hidden = false): Promise<{ files: File[]; missed: number }> {
  const entries = [...(data?.items ?? [])].flatMap((item) => (item.kind === "file" && item.webkitGetAsEntry()) || []);
  if (!entries.some((entry) => entry.isDirectory)) return { files: [...(data?.files ?? [])], missed: 0 };
  const files: File[] = [];
  let missed = 0;
  const walk = async (entry: FileSystemEntry, inside: boolean): Promise<void> => {
    const path = entry.fullPath.replace(/^\//, "");
    if (inside && (hidden ? isLitter : isJunk)(entry.name)) return;
    try {
      if (entry.isFile) {
        const file = await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail));
        if (inside) places.set(file, path);
        files.push(file);
        return;
      }
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        // A reader gives at most 100 entries each time.
        const some = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail));
        if (!some.length) break;
        for (const one of some) await walk(one, true);
      }
    } catch (error) {
      console.error(error);
      missed++;
    }
  };
  for (const entry of entries) await walk(entry, false);
  return { files: files.sort(byPath), missed };
}
