import { collect } from "../lib/pass";

/** Prepare what the address asks for, as in /video/#gif, and again if the menu asks for something else. */
export function startWith(prepare: (what: string) => void): void {
  const read = () => {
    const what = decodeURIComponent(location.hash.slice(1));
    if (!what) return;
    // Reloading must not undo what the person changed later.
    history.replaceState(null, "", location.pathname + location.search);
    prepare(what);
  };
  addEventListener("hashchange", read);
  read();
}

/** Take the files chosen on the home page. */
export const receive = (add: (files: File[]) => void): void =>
  void collect().then((files) => files.length && add(files), console.error);
