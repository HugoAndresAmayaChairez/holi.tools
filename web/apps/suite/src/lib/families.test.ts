import { describe, expect, it } from "vitest";
import { FAMILIES, familyOf, listOf, shelf, tasksIn } from "./families";
import { say } from "./i18n";
import { LANGS, PAGES } from "./site";
import { LANDINGS } from "./landings";
import { TASKS } from "./tasks";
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
  it("send people back from the page of a task too", () => {
    const back = (id: string, from?: string) => listOf(TASKS.filter((task) => task.id === id), from)?.id;
    expect(back("video-whatsapp")).toBe("video");
    expect(back("video-whatsapp", "compress")).toBe("compress");
    expect(back("video-whatsapp", "excel")).toBe("video");
    expect(back("qr-wifi", "pdf")).toBeUndefined();
  });
  it("hold the page of each task in the folder of its main list", () => {
    for (const { task: id, es, en } of LANDINGS) {
      const list = listOf(TASKS.filter((task) => task.id === id));
      // Scan and Transcribe have their own folder.
      if (!list || /^.es.(escanear|transcribir)./.test(es.path)) continue;
      expect(es.path.startsWith(PAGES[list.page].es.path), es.path).toBe(true);
      expect(en.path.split("/")[1], en.path).toBe(PAGES[list.page].en.path.split("/")[1]);
    }
  });
});
