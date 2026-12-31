import { describe, expect, it } from "vitest";
import { FAMILIES, familyOf, shelf, tasksIn } from "./families";
import { say } from "./i18n";
import { LANGS, PAGES } from "./site";
import { TOOLS } from "./tools";

describe("families", () => {
  it("have something to offer, and say each tool once", () => {
    for (const family of FAMILIES) expect(tasksIn(family.id).length, family.id).toBeGreaterThan(1);
    for (const { id } of LANGS) {
      const paths = Object.values(PAGES).map((page) => page[id].path);
      expect(new Set(paths).size).toBe(paths.length);
    }
  });
  it("leave no tool out of the home page", () => {
    const names = shelf("es", say("es")).map((item) => item.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of TOOLS) expect(FAMILIES.some((family) => family.id === tool.family) || names.includes(tool.es ?? tool.name), tool.id).toBe(true);
  });
  it("send people back where they came from", () => {
    expect(familyOf("pdfCompress")?.id).toBe("pdf");
    expect(familyOf("pdfCompress", "compress")?.id).toBe("compress");
    expect(familyOf("pdfCompress", "audio")?.id).toBe("pdf");
    expect(familyOf("pdfBank", "pdf")?.id).toBe("pdf");
    expect(familyOf("drop", "pdf")).toBeUndefined();
  });
});
