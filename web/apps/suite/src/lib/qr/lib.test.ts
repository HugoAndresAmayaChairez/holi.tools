import { emptyPage } from "@holi/qr-live";
import { describe, expect, it } from "vitest";
import { matches, TOOLS } from "../tools";
import { fileName } from "../files";
import { grid, parseRows } from "./batch";
import { isWeb, KINDS, kindOf, link, suggestName } from "./content";
import { contrast, DEFAULT_DESIGN, levelOf, readDesign } from "./design";
import { create, fromBackup, fromLink, lookOf, textOf, toBackup } from "./library";
import { codeScene, posterScene, toSvg, wrap } from "./scene";

const build = (kind: string, data: Record<string, string>) => kindOf(kind).build(data);

describe("content", () => {
  it("gives nothing for empty fields", () => {
    for (const kind of KINDS) expect(kind.build({}), kind.id).toBe("");
  });
  it("adds a scheme only when one is missing", () => {
    expect(link("ejemplo.com/a")).toBe("https://ejemplo.com/a");
    expect(link("ejemplo.com:8080/a")).toBe("https://ejemplo.com:8080/a");
    expect(link("http://ejemplo.com")).toBe("http://ejemplo.com");
    expect(link("spotify:track:1")).toBe("spotify:track:1");
  });
  it("escapes wifi names and drops the password of open networks", () => {
    expect(build("wifi", { ssid: "Casa;1", pass: 'a:b"', sec: "WPA" })).toBe('WIFI:T:WPA;S:Casa\\;1;P:a\\:b\\";;');
    expect(build("wifi", { ssid: "Plaza", pass: "x", sec: "nopass" })).toBe("WIFI:T:nopass;S:Plaza;;");
  });
  it("writes a contact with only the filled rows", () => {
    const text = build("vcard", { name: "Ana Torres", tel: "+52 555 010 0199", org: "Luz, S.A." });
    expect(text).toContain("N:Torres;Ana;;;");
    expect(text).toContain("TEL:+525550100199");
    expect(text).toContain("ORG:Luz\\, S.A.");
    expect(text).not.toContain("EMAIL");
  });
  it("writes dates in local time", () => {
    const text = build("event", { event: "Cena", start: "2027-02-12T18:00" });
    expect(text).toContain("DTSTART:20270212T180000");
    expect(text).not.toContain("DTEND");
  });
  it("cleans phones, users and amounts", () => {
    expect(build("whatsapp", { tel: "+52 (555) 010", msg: "¿Hay mesa?" })).toBe(
      "https://wa.me/52555010?text=%C2%BFHay%20mesa%3F",
    );
    expect(build("instagram", { user: "@holi" })).toBe("https://instagram.com/holi");
    expect(build("bitcoin", { btc: "bc1x", amount: "0,5" })).toBe("bitcoin:bc1x?amount=0.5");
  });
  it("proposes short names", () => {
    expect(suggestName(kindOf("url"), { url: "https://www.ejemplo.com/menu/" })).toBe("ejemplo.com/menu");
    expect(suggestName(kindOf("wifi"), { ssid: "Casa" })).toBe("Wifi Casa");
  });
});

describe("design", () => {
  it("drops unknown or unsafe values", () => {
    const design = readDesign({ body: "x", ink: '"/><script>', logo: "file", logoFile: "data:image/svg+xml,<a>", margin: 99 });
    expect(design.body).toBe(DEFAULT_DESIGN.body);
    expect(design.ink).toBe(DEFAULT_DESIGN.ink);
    expect(design.logo).toBe("");
    expect(design.margin).toBe(8);
  });
  it("raises correction with a logo and measures contrast", () => {
    expect(levelOf({ ...DEFAULT_DESIGN, logo: "cup" })).toBe("H");
    expect(contrast({ ...DEFAULT_DESIGN, ink: "#000000" })).toEqual({ ratio: 21, dark: true });
    expect(contrast({ ...DEFAULT_DESIGN, ink: "#ffffff", paper: "#000000" }).dark).toBe(false);
  });
});

describe("scene", () => {
  const paths = { size: 25, clear: 5, body: "M8 8h1v1h-1z", frame: "M0 0h7v7h-7z", ball: "M2 2h3v3h-3z" };
  it("keeps the quiet zone and leaves room for the label", () => {
    const flat = codeScene(paths, { ...DEFAULT_DESIGN, label: "none" }, null);
    expect([flat.width, flat.height]).toEqual([33, 33]);
    expect(codeScene(paths, DEFAULT_DESIGN, null).height).toBeGreaterThan(33);
  });
  it("links gradients by the id it is given", () => {
    const svg = toSvg(codeScene(paths, { ...DEFAULT_DESIGN, fill: "radial" }, null), "uno");
    expect(svg).toContain('id="uno-t"');
    expect(svg).toContain("url(#uno-t)");
  });
  it("keeps the sign inside its page", () => {
    const title = [{ width: 5, d: "M0 0" }, { width: 4, d: "M0 0" }];
    const scene = posterScene(paths, DEFAULT_DESIGN, title);
    for (const shape of scene.shapes) expect(shape.y).toBeLessThan(scene.height);
    expect(wrap("uno dos tres", 7, (text) => text.length)).toEqual(["uno dos", "tres"]);
  });
});

describe("batch", () => {
  it("reads commas, tabs, quotes and headers", () => {
    expect(parseRows("nombre,url\nMesa 1, https://a.mx/1\n\nhttps://a.mx/2").rows).toEqual([
      { name: "Mesa 1", text: "https://a.mx/1" },
      { name: "https://a.mx/2", text: "https://a.mx/2" },
    ]);
    expect(parseRows('A\t"uno, ""dos"""\r\nB\ttres').rows).toEqual([
      { name: "A", text: 'uno, "dos"' },
      { name: "B", text: "tres" },
    ]);
  });
  it("says how many rows did not fit", () => {
    expect(parseRows(Array(1003).fill("a,b").join("\n")).left).toBe(3);
  });
  it("keeps every cell on the page", () => {
    for (const paper of ["carta", "a4"] as const)
      for (const columns of [2, 3, 4, 5]) {
        const made = grid(paper, columns, true);
        expect(made.origin.y).toBeGreaterThanOrEqual(29);
        expect(made.perPage).toBe(made.columns * made.rows);
      }
  });
});

describe("files and tools", () => {
  it("rejects files that are not a backup", () => {
    expect(() => fromBackup("{}")).toThrow();
    expect(fromBackup('{"app":"holi-qr","version":1,"codes":[null,{"id":"a","kind":"url","data":{"url":"x","n":3}}]}')).toMatchObject([
      { id: "a", data: { url: "x" }, name: "Sin nombre" },
    ]);
  });
  it("makes safe file names", () => {
    expect(fileName("Menú / terraza: día")).toBe("Menu-terraza-dia");
    expect(fileName("///")).toBe("codigo-qr");
  });
  it("finds tools without accents", () => {
    expect(TOOLS.filter((tool) => matches(tool, "código")).map((tool) => tool.id)).toEqual(["qr"]);
    expect(TOOLS.filter((tool) => matches(tool, "zzz"))).toEqual([]);
  });
});

describe("editable codes", () => {
  const answer = { id: "BCDFGHJ", state: "on" as const, target: "https://ejemplo.com/", page: null, rules: {}, created: 1, updated: 2, total: 7 };
  const code = create({ name: "Menú", folder: "Local", kind: "url", data: { url: "ejemplo.com" }, design: DEFAULT_DESIGN });

  it("only offers them for kinds that open a web page", () => {
    expect(KINDS.filter(isWeb).map((kind) => kind.id)).toEqual(["url", "whatsapp", "place", "instagram", "tiktok", "facebook", "youtube", "app", "review"]);
  });
  it("draws the short link, not where it goes", () => {
    const live = fromLink({ ...answer, look: lookOf(code) }, code);
    expect(textOf(live)).toMatch(/\/BCDFGHJ$/);
    expect(textOf(code)).toBe("https://ejemplo.com");
    expect([live.id, live.name, live.folder, live.live?.total]).toEqual([code.id, "Menú", "Local", 7]);
  });
  it("sends the server only what the kind and the design use", () => {
    const look = lookOf({ ...code, data: { url: "ejemplo.com", ssid: "Casa", pass: "secreta" }, design: { ...DEFAULT_DESIGN, logo: "heart", logoFile: "data:image/png;base64,AAAA" } });
    expect(look.data).toEqual({ url: "ejemplo.com" });
    expect(look.design.logoFile).toBe("");
  });
  it("rebuilds a code on another device even without its design", () => {
    const live = fromLink({ ...answer, look: { kind: "nada" } });
    expect([live.kind, live.data.url, live.id]).toEqual(["url", "https://ejemplo.com/", "live-BCDFGHJ"]);
  });
  it("survives a backup", async () => {
    const page = { ...fromLink({ ...answer, target: null, look: {}, page: emptyPage("menu", "es") }) };
    const [back] = fromBackup(await toBackup([page]).text());
    expect(back).toEqual(page);
  });
});
