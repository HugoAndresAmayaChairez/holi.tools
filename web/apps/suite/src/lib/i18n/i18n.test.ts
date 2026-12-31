import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { say } from ".";
import { monthOf } from "../lists/kind";
import { LANGS, PAGE_IDS, pageOf } from "../site";
import { TASKS, tasksOf } from "../tasks";
import { en } from "./en";
import { PACKS } from "./packs";
import type { Pack } from "./types";

/** Languages with a folder: all but English and Spanish. */
const NEW = LANGS.filter(({ id }) => id !== "en" && id !== "es");

describe("texts", () => {
  it.each(LANGS.filter(({ id }) => id !== "es"))("keep every value of a sentence in $name", ({ id }) => {
    const marks = (text: string) => [...new Set(text.match(/\{\d\}/g))].sort().join();
    for (const [es, words] of Object.entries(PACKS[id].words)) {
      expect(words.trim(), es).not.toBe("");
      expect(marks(words), es).toBe(marks(es));
    }
  });
  it("fill in the values", () => {
    expect(say("en")("Van {0} de {1}", 2, 5)).toBe("2 of 5 done");
    expect(say("es")("Van {0} de {1}", 2, 5)).toBe("Van 2 de 5");
  });
  it.each(NEW)("name every task and nothing that does not exist in $name", ({ id }) => {
    const t = say(id);
    const names = tasksOf(id).map((task) => t(task.name));
    expect(new Set(names).size).toBe(names.length);
    for (const text of Object.keys(PACKS[id].words)) expect(en, text).toHaveProperty([text]);
    for (const task of Object.keys(PACKS[id].search)) expect(TASKS.some((item) => item.id === task) || task === "qr-page", task).toBe(true);
    for (const words of [...Object.values(PACKS[id].search), PACKS[id].empty]) expect(words).toMatch(/^[a-z\d ]+$/);
  });
  it.each(NEW)("explain privacy in $name", ({ id }) => {
    const { parts, ...rest } = (PACKS[id] as Pack).privacy;
    for (const text of [...parts.flat(), ...Object.values(rest)]) expect(text.length).toBeGreaterThan(2);
    expect(parts.length).toBe(PACKS.pt.privacy.parts.length);
  });
});

describe("pages", () => {
  const all = PAGE_IDS.flatMap((page) => LANGS.flatMap(({ id }) => { const words = pageOf(page, id); return words ? { id, ...words } : []; }));
  it("have one address per page and language", () => {
    expect(new Set(all.map((page) => page.path)).size).toBe(all.length);
    for (const { id, path } of all) expect(path, path).toMatch(id === "en" ? /^\/(?!(es|pt|fr|de|it)\/)([a-z\d-]+\/)*$/ : new RegExp(`^/${id}/([a-z\\d-]+/)*$`));
  });
  it("have titles and descriptions that fit in a search result", () => {
    for (const { title, description } of all) {
      expect(title.length, title).toBeLessThanOrEqual(60);
      expect(description.length, description).toBeLessThanOrEqual(160);
    }
  });
});

describe("what a language needs outside its texts", () => {
  it.each(LANGS)("has a picture to share and several cores for the voice in $name", ({ id }) => {
    expect(readFileSync(`public/og/${id}.png`).length).toBeGreaterThan(1000);
    const headers = readFileSync("public/_headers", "utf8");
    for (const page of ["voice", "speak"] as const) {
      const path = pageOf(page, id)?.path;
      if (path) expect(headers).toContain(`\n${path}*\n  Cross-Origin-Opener-Policy: same-origin\n`);
    }
  });
  it.each(LANGS)("reads its months in a list in $name", ({ locale }) => {
    for (const month of ["long", "short"] as const) {
      const name = new Intl.DateTimeFormat(locale, { month, timeZone: "UTC" });
      for (let at = 0; at < 12; at++) {
        const word = name.format(new Date(Date.UTC(2026, at, 15))).replace(".", "");
        expect(monthOf(word), word).toBe(at + 1);
      }
    }
  });
});
