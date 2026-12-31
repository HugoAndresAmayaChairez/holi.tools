import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAMILIES, familyOf, listOf, shelf, tasksIn } from "./families";
import { say } from "./i18n";
import { LANGS, pageOf, PAGE_IDS } from "./site";
import { copyOf, LANDINGS } from "./landings";
import { TASKS } from "./tasks";
import { nameOf, TOOLS } from "./tools";

describe("families", () => {
  it("have something to offer, and say each tool once", () => {
    for (const family of FAMILIES) expect(tasksIn(family.id).length, family.id).toBeGreaterThan(1);
    for (const { id } of LANGS) {
      const paths = PAGE_IDS.flatMap((page) => pageOf(page, id)?.path ?? []);
      expect(new Set(paths).size).toBe(paths.length);
    }
  });
  it.each(LANGS)("leave no tool out of the home page in $name", ({ id }) => {
    const names = shelf(id, say(id)).map((item) => item.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of TOOLS) expect(FAMILIES.some((family) => family.id === tool.family) || names.includes(nameOf(tool, id)), tool.id).toBe(true);
  });
  it("no old address hides a page", () => {
    // Cloudflare follows a redirect even where there is a page.
    const rules = readFileSync("public/_redirects", "utf8").split("\n").filter(Boolean).map((rule) => rule.split(" ")[0]);
    const hides = (rule: string, path: string) => (rule.endsWith("*") ? path.startsWith(rule.slice(0, -1)) : path === rule);
    for (const { id } of LANGS) for (const page of PAGE_IDS) {
      const path = pageOf(page, id)?.path;
      if (path) expect(rules.filter((rule) => hides(rule, path)), path).toEqual([]);
    }
  });
  it("every page has a main heading", () => {
    // Drop has it in its component, and Connect writes it once it knows who asks.
    const without = readdirSync("src/views").filter((view) => !readFileSync(`src/views/${view}`, "utf8").includes("<h1"));
    expect(without).toEqual(["Connect.astro", "Drop.astro"]);
  });
  it("send people back where they came from", () => {
    expect(familyOf("pdfCompress")?.id).toBe("pdf");
    expect(familyOf("pdfCompress", "compress")?.id).toBe("compress");
    expect(familyOf("pdfCompress", "audio")?.id).toBe("pdf");
    expect(familyOf("pdfBank", "pdf")?.id).toBe("pdf");
    expect(familyOf("drop", "pdf")).toBeUndefined();
  });
  it("send people back from the page of a task too", () => {
    const back = (id: string, from?: string) => listOf(TASKS.filter((task) => task.id === id), from)?.id;
    expect(back("video-whatsapp")).toBe("video");
    expect(back("video-whatsapp", "compress")).toBe("compress");
    expect(back("video-whatsapp", "excel")).toBe("video");
    expect(back("qr-wifi", "pdf")).toBeUndefined();
  });
  it("hold the page of each task in the folder of its main list", () => {
    for (const landing of LANDINGS) {
      const list = listOf(TASKS.filter((task) => task.id === landing.task));
      // Scan and Transcribe have their own folder.
      if (!list || ["scan", "voice"].includes(TASKS.find((task) => task.id === landing.task)!.tool)) continue;
      for (const { id } of LANGS) {
        const path = copyOf(landing, id)!.path;
        expect(path.startsWith(pageOf(list.page, id)!.path), path).toBe(true);
      }
    }
  });
});
