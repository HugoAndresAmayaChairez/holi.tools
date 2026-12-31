import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LANDINGS } from "./landings";
import { LANGS, PAGES } from "./site";
import { TASKS, tasksAfter } from "./tasks";

const known = (id: string) => TASKS.some((task) => task.id === id) || id === "qr-page";
const guides = LANGS.flatMap(({ id: lang }) =>
  readdirSync(`src/guides/${lang}`).map((file) => {
    const text = readFileSync(`src/guides/${lang}/${file}`, "utf8");
    const read = (key: string) => new RegExp(`^${key}: "?(.*?)"?$`, "m").exec(text)?.[1] ?? "";
    return { lang, file, path: read("path"), title: read("title"), description: read("description"), date: read("date"), task: read("task"), also: read("also").replace(/[[\]\s]/g, "").split(",") };
  }));
const pages = [...LANDINGS.flatMap((item) => LANGS.map(({ id: lang }) => ({ lang, ...item[lang] }))), ...guides];

describe("pages of one task and guides", () => {
  it("have their own address, in their language", () => {
    const taken = Object.values(PAGES).flatMap((page) => LANGS.map(({ id }) => page[id].path as string));
    const all = [...taken, ...pages.map((page) => page.path)];
    expect(new Set(all).size).toBe(all.length);
    for (const { lang, path } of pages) expect(path, path).toMatch(lang === "es" ? /^\/es\/[a-z-]+\/[a-z\d-]+\/$/ : /^\/(?!es\/)[a-z-]+\/[a-z\d-]+\/$/);
  });
  it("fit in a search result", () => {
    for (const { title, description } of pages) {
      expect(`${title} | Holi`.length, title).toBeLessThanOrEqual(60);
      expect(description.length, description).toBeLessThanOrEqual(160);
      expect(description.length, description).toBeGreaterThan(70);
    }
  });
  it("lead to tasks that exist", () => {
    for (const { task, also } of [...LANDINGS, ...guides]) for (const id of [task, ...also]) expect(known(id), id).toBe(true);
    for (const { date, file } of guides) expect(date, file).toMatch(/^\d{4}-\d\d-\d\d$/);
  });
});

describe("next steps", () => {
  const after = (...args: Parameters<typeof tasksAfter>) => tasksAfter(...args).map((task) => task.id);
  it("go to another tool that takes the file", () => {
    expect(after(["pdf"], "scan")).toEqual(["pdf-sign", "pdf-compress", "pdf-merge", "pdf-lock"]);
    expect(after(["video"], "record")).toContain("voice-video");
    expect(after(["image", "image"], "image")).toEqual(["pdf-photos", "drop-files"]);
  });
  it("stay quiet when there is nothing sensible to offer", () => {
    expect(after(["image"], "qr")).toEqual([]);
    expect(after(["other"], "voice")).toEqual([]);
    expect(after(["image", "pdf"], "metadata")).toEqual([]);
  });
});
