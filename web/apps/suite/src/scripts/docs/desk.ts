import { draw, onProgress, toPdf, type Job } from "../../lib/docs/engine";
import { erase, keep, pack, readAll, unpack, type Kept, type Shelf } from "../../lib/docs/store";
import { fileName, saveFile } from "../../lib/files";
import { LOCALE, t, type Text } from "../../lib/i18n";
import { takeFiles } from "../files";
import { $, el, History, line, toast, work } from "../ui";
import { ICONS } from "./fields";

/** What a kind of document brings; the desk does the rest: preview, saving, undo and downloads. */
export interface Plan<T extends Kept> {
  shelf: Shelf;
  /** Which of the saved documents belong to this page. */
  mine(value: T): boolean;
  /** The first document, or the one that follows `before`. */
  fresh(before?: T): T;
  copy(value: T): T;
  isBlank(value: T): boolean;
  /** An invented one with the same look, shown while there is nothing written. */
  example(value: T): T;
  nameOf(value: T): string;
  file(value: T): string;
  job(value: T, preview: boolean): Promise<Job>;
  read(found: unknown): T | null;
  /** Draw every control from the document. */
  show(value: T): void;
  /** After each new preview. */
  drawn(value: T, pages: number): void;
  picture(file: File): void;
  words: { new: Text; all: Text; gone: Text };
}
const CAN_KEEP = typeof indexedDB !== "undefined";

export class Desk<T extends Kept> {
  now!: T;
  all: T[] = [];
  private history!: History<T>;
  private timer = 0;
  private unsaved = false;
  private drawing = false;
  private again = false;
  private warned = false;
  private stage = $("#pages");
  private button = $<HTMLButtonElement>("#export");

  constructor(private plan: Plan<T>) {}

  async start(wanted = ""): Promise<void> {
    const { plan } = this;
    if (CAN_KEEP) {
      try {
        this.all = await readAll<T>(plan.shelf);
      } catch (error) {
        console.warn(error);
      }
    }
    this.now = this.all.find((one) => one.id === wanted) ?? this.all.find(plan.mine) ?? plan.fresh();
    this.history = new History(structuredClone(this.now), (value) => {
      this.now = structuredClone(value);
      this.save();
      plan.show(this.now);
      void this.draw();
    });
    onProgress((share) => {
      $("#wait-bar").style.setProperty("--done", String(share));
    });
    plan.show(this.now);
    this.list();
    this.bind();
    await this.draw();
  }

  /** Something was written. Letters of the same field are one step of Undo. */
  changed = (key = ""): void => {
    this.history.put(structuredClone(this.now), key);
    this.save();
    void this.draw();
  };
  /** Something was added, moved or removed, so the form is drawn again too. */
  rebuilt = (): void => {
    this.changed();
    this.plan.show(this.now);
  };

  private save(): void {
    this.unsaved = true;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 500);
  }
  async flush(): Promise<void> {
    if (!this.unsaved) return;
    clearTimeout(this.timer);
    this.unsaved = false;
    const { now, plan } = this;
    if (plan.isBlank(now) && !this.all.some((one) => one.id === now.id)) return;
    now.at = Date.now();
    this.all = [structuredClone(now), ...this.all.filter((one) => one.id !== now.id)];
    this.list();
    try {
      await keep(plan.shelf, now);
    } catch (error) {
      console.warn(error);
      if (!this.warned) toast(t("Este navegador no deja guardar. Descarga tu PDF y un respaldo antes de cerrar."));
      this.warned = true;
    }
  }

  open(value: T): void {
    void this.flush();
    this.now = structuredClone(value);
    this.history.reset(structuredClone(value));
    this.plan.show(this.now);
    this.list();
    this.stage.scrollTop = 0;
    void this.draw();
  }
  async remove(value: T): Promise<void> {
    await this.flush();
    this.all = this.all.filter((one) => one.id !== value.id);
    void erase(this.plan.shelf, value.id).catch(console.warn);
    if (value.id === this.now.id) this.open(this.all.find(this.plan.mine) ?? this.plan.fresh());
    else this.list();
    toast(t(this.plan.words.gone), {
      name: t("Deshacer"),
      run: () => {
        void keep(this.plan.shelf, value).catch(console.warn);
        this.all = [value, ...this.all];
        this.open(value);
      },
    });
  }

  private list(): void {
    const { plan } = this;
    const mine = this.all.filter(plan.mine);
    $("#mine-name").textContent = plan.nameOf(this.now) || t(plan.words.new);
    const day = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" });
    $("#mine-list").replaceChildren(
      ...mine.map((one) =>
        el("div", { class: "kept", "aria-current": one.id === this.now.id ? "true" : undefined },
          el("button", { type: "button", onclick: () => { this.menu(false); this.open(one); } }, el("b", {}, plan.nameOf(one) || t("Sin nombre")), el("small", {}, day.format(one.at))),
          el("button", { type: "button", class: "tiny", title: t("Borrar"), "aria-label": t("Borrar {0}", plan.nameOf(one)), onclick: () => void this.remove(one) }, line(ICONS.trash, 18)),
        ),
      ),
    );
    $("#mine-none").hidden = mine.length > 0;
    $<HTMLButtonElement>("#mine-copy").disabled = plan.isBlank(this.now);
    $<HTMLButtonElement>("#mine-pack").disabled = !this.all.length;
  }
  private menu(open: boolean): void {
    $("#mine-menu").hidden = !open;
    $("#mine").setAttribute("aria-expanded", String(open));
  }

  private bind(): void {
    const { plan } = this;
    const menu = $("#mine-menu");
    const opener = $("#mine");
    opener.addEventListener("click", () => {
      void this.flush();
      this.menu(menu.hidden);
    });
    addEventListener("pointerdown", (event) => {
      if (!menu.hidden && !menu.contains(event.target as Node) && !opener.contains(event.target as Node)) this.menu(false);
    });
    addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) {
        this.menu(false);
        opener.focus();
      }
    });
    $("#mine-new").addEventListener("click", async () => {
      this.menu(false);
      await this.flush();
      this.open(plan.fresh(this.all.find(plan.mine)));
    });
    $("#mine-copy").addEventListener("click", async () => {
      this.menu(false);
      await this.flush();
      this.open(plan.copy(this.now));
      this.save();
      await this.flush();
      toast(t("Trabajas en la copia. El original se queda igual."));
    });
    $("#mine-pack").addEventListener("click", async () => {
      this.menu(false);
      await this.flush();
      await saveFile(`holi-${plan.shelf === "resumes" ? "curriculums" : "documentos"}.json`, await pack(plan.shelf, this.all));
    });
    $("#example").addEventListener("click", () => {
      const { id, at } = this.now;
      this.now = { ...plan.example(this.now), id, at };
      this.rebuilt();
    });
    takeFiles((files) => void this.take(files));
    addEventListener("pagehide", () => void this.flush());
    document.addEventListener("visibilitychange", () => document.hidden && void this.flush());
    $("#again").addEventListener("click", () => void this.draw());
    this.button.addEventListener("click", () => void work(this.button, t("Descargado"), () => this.download()));
    this.button.addEventListener("settled", () => this.ready());

    // Touching the page opens the field that wrote it.
    this.stage.addEventListener("click", (event) => {
      const link = (event.target as Element).closest("a");
      if (!link) return;
      event.preventDefault();
      if (!plan.isBlank(this.now)) this.find((link.getAttribute("href") ?? "").slice(1));
      else this.find("name") || this.find("from-name");
    });
    for (const button of document.querySelectorAll<HTMLButtonElement>("#views button"))
      button.addEventListener("click", () => this.view(button.value));
  }
  view(name: string): void {
    $("#app").dataset.show = name;
    for (const button of document.querySelectorAll<HTMLButtonElement>("#views button")) button.setAttribute("aria-pressed", String(button.value === name));
  }
  /** Take the person to a field: open its card, bring it into view and mark it. */
  find(at: string): boolean {
    const target = document.querySelector<HTMLElement>(`[data-at="${CSS.escape(at)}"]`);
    if (!target) return false;
    this.view(target.closest(".right") ? "look" : "write");
    for (let card: HTMLElement | null = target; card; card = card.parentElement) if (card instanceof HTMLDetailsElement) card.open = true;
    const input = target.matches("input, textarea, select") ? target : target.querySelector<HTMLElement>("input:not([type=file]), textarea, select");
    (input ?? target).focus({ preventScroll: true });
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    const mark = target.closest<HTMLElement>(".field, .entry, .card") ?? target;
    mark.classList.remove("found-it");
    requestAnimationFrame(() => mark.classList.add("found-it"));
    setTimeout(() => mark.classList.remove("found-it"), 1200);
    return true;
  }

  private async take(files: File[]): Promise<void> {
    for (const file of files) {
      if (/\.json$/i.test(file.name)) {
        const found = file.size < 60e6 ? unpack(await file.text()) : null;
        if (found?.kind !== this.plan.shelf) {
          toast(t("Ese archivo no es un respaldo de esta herramienta."));
          continue;
        }
        const read = found.items.map((item) => this.plan.read(item)).filter((item): item is T => !!item);
        await this.flush();
        for (const one of read) {
          this.all.push(one);
          await keep(this.plan.shelf, one).catch(console.warn);
        }
        const first = read.find(this.plan.mine);
        if (first) this.open(first);
        else this.list();
        toast(t("Respaldo abierto: {0}", read.length));
      } else if (file.type.startsWith("image/") || /\.hei[cf]$/i.test(file.name)) this.plan.picture(file);
      else toast(t("Aquí puedes soltar una imagen o un respaldo de Holi."));
    }
  }

  private ready(): void {
    this.button.disabled = this.plan.isBlank(this.now) || !this.stage.childElementCount;
  }
  /** Draw the page again. While one is being made, only the latest change waits. */
  async draw(): Promise<void> {
    if (this.drawing) {
      this.again = true;
      return;
    }
    this.drawing = true;
    const blank = this.plan.isBlank(this.now);
    const value = blank ? this.plan.example(this.now) : this.now;
    try {
      const pages = await draw(await this.plan.job(value, true));
      const old = [...this.stage.children] as HTMLElement[];
      pages.forEach((svg, at) => {
        const sheet = old[at] ?? el("div", { class: "sheet", role: "img" });
        sheet.innerHTML = svg;
        sheet.setAttribute("aria-label", t("Página {0} de {1}", at + 1, pages.length));
        const [, , width, height] = sheet.firstElementChild!.getAttribute("viewBox")!.split(" ").map(Number);
        sheet.style.setProperty("--w", String(width));
        sheet.style.aspectRatio = `${width} / ${height}`;
        for (const link of sheet.querySelectorAll("a")) link.setAttribute("tabindex", "-1");
        if (!old[at]) this.stage.append(sheet);
      });
      old.slice(pages.length).forEach((sheet) => sheet.remove());
      $("#wait").hidden = true;
      $("#broken").hidden = true;
      $("#hello").hidden = !blank;
      this.stage.classList.toggle("is-example", blank);
      const where = $("#where");
      where.hidden = blank;
      where.textContent = pages.length === 1 ? t("1 página") : t("{0} páginas", pages.length);
      this.plan.drawn(this.now, pages.length);
    } catch (error) {
      console.error(error);
      $("#wait").hidden = true;
      $("#broken").hidden = false;
    }
    this.ready();
    this.drawing = false;
    if (this.again) {
      this.again = false;
      await this.draw();
    }
  }
  private async download(): Promise<void> {
    await this.flush();
    const blob = await toPdf(await this.plan.job(this.now, false));
    await saveFile(`${fileName(this.plan.file(this.now), "holi")}.pdf`, blob);
  }
}
