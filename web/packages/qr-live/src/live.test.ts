import { describe, expect, it } from "vitest";
import { contactOf, linksOf, newId, newKey, readId, readKey, readLink, readPage, readRules, readTarget, renderPage, SAMPLE_ID, toPublish } from ".";

const places = { self: "https://s.test/BCDFGHJ", home: "https://holi.tools" };

describe("addresses", () => {
  it("makes ids it can read back in any case", () => {
    const ids = Array.from({ length: 500 }, newId);
    expect(new Set(ids).size).toBe(500);
    for (const id of ids) expect(readId(id.toLowerCase())).toBe(id);
    expect(ids).not.toContain(SAMPLE_ID);
    expect(readId("HOLA123")).toBe("");
  });
  it("reads a key however it is typed", () => {
    const key = newKey();
    expect(key).toMatch(/^HOLI(-\w{4}){7}$/);
    expect(readKey(` ${key.toLowerCase().replaceAll("-", " ")} `)).toBe(key);
    expect(readKey(key.slice(0, -1))).toBe("");
    expect(readKey("")).toBe("");
  });
  it("only sends people to the web", () => {
    expect(readTarget("https://ejemplo.com/menú")).toBe("https://ejemplo.com/men%C3%BA");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "https://banco.com@malo.com", "localhost", "https://localhost/x", "", 3, `https://a.com/${"x".repeat(2100)}`]) {
      expect(readTarget(bad), String(bad)).toBe("");
    }
  });
  it("understands what people type in a link", () => {
    expect(readLink("ejemplo.com/tienda")).toBe("https://ejemplo.com/tienda");
    expect(readLink("ana@ejemplo.com")).toBe("mailto:ana@ejemplo.com");
    expect(readLink("+52 (55) 1234-5678")).toBe("tel:+525512345678");
    expect(readLink("javascript:alert(1)")).toBe("");
    expect(readLink("mailto:javascript:alert(1)")).toBe("");
  });
  it("rejects rules that make no sense", () => {
    expect(readRules({ until: "2027-01-31", ios: "https://apps.apple.com/x" })).toEqual({ until: "2027-01-31", ios: "https://apps.apple.com/x" });
    expect(readRules({ until: "mañana" })).toBeNull();
    expect(readRules({ android: "javascript:1" })).toBeNull();
    expect(readRules({})).toEqual({});
  });
});

describe("pages", () => {
  it("turns anything into a page and keeps to the limits", () => {
    expect(readPage(null).kind).toBe("links");
    const page = readPage({ title: "x".repeat(500), theme: "__proto__", links: Array(90).fill({ a: 1, b: null }), photo: "data:image/svg+xml;base64,AAAA" });
    expect([page.title.length, page.theme, page.links.length, page.photo]).toEqual([80, "sun", 40, ""]);
  });
  it("never lets text become markup", () => {
    const evil = `"><script>alert(1)</script>`;
    const row = { a: evil, b: evil, c: evil, head: false };
    for (const kind of ["links", "menu", "card"]) {
      const card = Object.fromEntries(["role", "org", "tel", "wa", "mail", "web", "place"].map((key) => [key, evil]));
      const html = renderPage(readPage({ kind, title: evil, about: evil, links: [row, { ...row, b: "https://a.com/\"onclick=1" }], menu: [row, { ...row, head: true }], card }), places);
      expect(html).not.toContain("<script");
      expect(html).not.toMatch(/"onclick/);
    }
    expect(renderPage(readPage({ links: [{ a: "x", b: "javascript:alert(1)" }] }), places)).not.toContain("javascript");
  });
  it("publishes only what is in use", () => {
    const page = toPublish(readPage({ kind: "menu", menu: [{ a: "Taco", b: "$20" }, { a: " ", b: "" }], links: [{ a: "Privado", b: "a.com" }], card: { tel: "555" } }));
    expect([page.menu.length, page.links.length, page.card.tel]).toEqual([1, 0, ""]);
  });
  it("lists the addresses to check", () => {
    expect(linksOf(readPage({ links: [{ a: "a", b: "a.com" }, { a: "b", b: "x@y.com" }, { a: "c", b: "c.com", head: true }] }))).toEqual(["https://a.com/"]);
  });
  it("writes a contact that keeps its fields apart", () => {
    const text = contactOf(readPage({ kind: "card", title: "Ana Torres Paz", card: { tel: "+52 55 1234", mail: "a@b.co\r\nTEL:666", org: "Uno; Dos", web: "ana.mx", place: "Calle 1, Centro" } }));
    expect(text).toContain("N:Torres Paz;Ana;;;\r\nFN:Ana Torres Paz\r\nORG:Uno\\; Dos");
    expect(text).toContain("EMAIL:a@b.co TEL:666");
    expect(text).toContain("ADR:;;Calle 1\\, Centro;;;;");
    expect(text).toContain("URL:https://ana.mx/");
  });
});
