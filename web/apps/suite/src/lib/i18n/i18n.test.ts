import { describe, expect, it } from "vitest";
import { en } from "./en";
import { say } from ".";
import { LANGS, PAGES } from "../site";

describe("texts", () => {
  it("keeps every value of a sentence in both languages", () => {
    const marks = (text: string) => [...new Set(text.match(/\{\d\}/g))].sort().join();
    for (const [es, words] of Object.entries(en)) expect(marks(words), es).toBe(marks(es));
  });
  it("fills in the values", () => {
    expect(say("en")("Van {0} de {1}", 2, 5)).toBe("2 of 5 done");
    expect(say("es")("Van {0} de {1}", 2, 5)).toBe("Van 2 de 5");
  });
});

describe("pages", () => {
  const all = Object.values(PAGES).flatMap((page) => LANGS.map(({ id }) => ({ id, ...page[id] })));
  it("has one address per page and language", () => {
    expect(new Set(all.map((page) => page.path)).size).toBe(all.length);
    for (const { id, path } of all) expect(path.startsWith("/es/")).toBe(id === "es");
  });
  it("has titles and descriptions that fit in a search result", () => {
    for (const { title, description } of all) {
      expect(title.length, title).toBeLessThanOrEqual(60);
      expect(description.length, description).toBeLessThanOrEqual(160);
    }
  });
});
