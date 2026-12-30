import { readFileSync } from "node:fs";
import { inflateSync, strFromU8, zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { layout, type Setup } from "./layout";
import { paint, THEMES } from "./paint";
import { guessMe, parseChat } from "./parse";
import { Pdf } from "./pdf";
import { readPhoto } from "./photo";
import { BOLD, isLarge, readFace, Typesetter } from "./type";
import { openZip } from "./zip";

const none = new Set<string>();
const when = (at: number) => new Date(at).toISOString().slice(0, 16);

describe("reading the export", () => {
  it("reads Android in Spanish, with photos, captions and long messages", () => {
    const text = [
      "30/12/2025, 8:05 p. m. - Los mensajes y las llamadas están cifrados de extremo a extremo.",
      "30/12/2025, 8:06 p. m. - Ana López: Hola: ¿llegaste?",
      "segunda línea",
      "",
      "12/11 no es una fecha de mensaje",
      "30/12/2025, 8:07 p. m. - Hugo: \u200eIMG-20251230-WA0001.jpg (archivo adjunto)",
      "Mira la vista",
      "30/12/2025, 12:07 a. m. - Hugo: <Multimedia omitido>",
      "31/12/2025, 12:00 p. m. - Hugo: Eliminaste este mensaje.",
      "31/12/2025, 12:01 p. m. - Ana López: Ya voy <Se editó este mensaje.>",
    ].join("\n");
    const chat = parseChat(text, "Chat de WhatsApp con Ana López.txt", new Set(["IMG-20251230-WA0001.jpg"]))!;
    expect(chat.title).toBe("Ana López");
    expect(chat.group).toBe(false);
    expect(chat.order).toBe("dmy");
    expect(chat.half).toBe(true);
    expect(guessMe(chat)).toBe("Hugo");
    expect(chat.messages.map(({ who, kind }) => [who, kind])).toEqual([["", "text"], ["Ana López", "text"], ["Hugo", "photo"], ["Hugo", "doc"], ["Hugo", "text"], ["Ana López", "text"]]);
    expect(chat.messages[1].text).toBe("Hola: ¿llegaste?\nsegunda línea\n\n12/11 no es una fecha de mensaje");
    expect(chat.messages[2]).toMatchObject({ file: "IMG-20251230-WA0001.jpg", text: "Mira la vista", missing: false });
    expect(chat.messages[3].missing).toBe(true);
    expect(chat.messages[4].deleted).toBe(true);
    expect(chat.messages[5]).toMatchObject({ edited: true, text: "Ya voy" });
    expect(when(chat.messages[1].at)).toBe("2025-12-30T20:06");
    expect(when(chat.messages[3].at)).toBe("2025-12-30T00:07");
    expect(when(chat.messages[4].at)).toBe("2025-12-31T12:00");
  });

  it("reads an iPhone group, where notices are signed by the group", () => {
    const text = [
      "[12/30/25, 8:05:01\u202fPM] Viaje: \u200eMessages and calls are end-to-end encrypted.",
      "[12/30/25, 8:05:02\u202fPM] Viaje: \u200eAna created this group",
      "\u200e[12/30/25, 8:06:10\u202fPM] ~\u202fAna: \u200e<attached: 00000003-PHOTO-2025-12-30-20-06-10.jpg>",
      "[12/30/25, 8:07:10\u202fPM] Luis: \u200eimage omitted",
      "[12/30/25, 8:08:10\u202fPM] Marta: @\u2068Ana\u2069 ok",
    ].join("\r\n");
    const chat = parseChat(text, "WhatsApp Chat - Viaje.zip", new Set(["00000003-PHOTO-2025-12-30-20-06-10.jpg"]))!;
    expect(chat).toMatchObject({ title: "Viaje", group: true, order: "mdy" });
    expect(chat.messages.map(({ who, kind }) => [who, kind])).toEqual([["", "text"], ["", "text"], ["Ana", "photo"], ["Luis", "photo"], ["Marta", "text"]]);
    expect(chat.messages[3].missing).toBe(true);
    expect(chat.messages[4].text).toBe("@Ana ok");
    expect(guessMe(chat)).toBe("");
  });

  it("reads the date shapes of other countries", () => {
    const read = (line: string) => when(parseChat(line, "", none)!.messages[0].at);
    expect(read("30.12.25, 20:15 - Jan: Hallo")).toBe("2025-12-30T20:15");
    expect(read("30-12-2025 20:15 - Jan: Hoi")).toBe("2025-12-30T20:15");
    expect(read("2025/12/30 20:15 - 花子: やあ")).toBe("2025-12-30T20:15");
    expect(read("2025/12/30, 午後8:15 - 花子: やあ")).toBe("2025-12-30T20:15");
    expect(read("[2025-12-30, 8:15:00 p.m.] Ana: hola")).toBe("2025-12-30T20:15");
    expect(parseChat("hola\nmundo", "", none)).toBeNull();
  });

  it("uses the order of the messages when a date can be read two ways", () => {
    const year = (lines: string[]) => parseChat(lines.map((line) => `${line}/25, 10:00 - A: x`).join("\n"), "", none)!;
    expect(year(["1/2", "2/2", "1/3"])).toMatchObject({ order: "dmy", unsure: false });
    expect(year(["2/1", "2/2", "3/1"])).toMatchObject({ order: "mdy", unsure: false });
    expect(year(["2/1"])).toMatchObject({ unsure: true });
  });

  it("does not take a notice with a colon for a person", () => {
    const chat = parseChat('30/12/25, 20:15 - Ana cambió el asunto a "Viaje: Cancún"\n30/12/25, 20:16 - Ana: va', "", none)!;
    expect(chat.messages.map(({ who }) => who)).toEqual(["", "Ana"]);
  });
});

describe("what the review found", () => {
  const chat = (lines: string[], files = none) => parseChat(lines.join("\n"), "", files)!;
  it("keeps the dates when someone pastes one written another way", () => {
    const found = chat(["30/12/2025, 20:15 - Ana: mira", "2024/12/30, 10:00 - Luis: pegado", "31/12/2025, 9:00 - Ana: ya"]);
    expect(found.order).toBe("dmy");
    expect(found.messages.map(({ at }) => when(at))).toEqual(["2025-12-30T20:15", "2025-12-31T09:00"]);
    expect(found.messages[0].text).toBe("mira\n2024/12/30, 10:00 - Luis: pegado");
  });
  it("reads dates with invisible marks and Arabic digits", () => {
    const found = chat(["30\u200f/12\u200f/2025، 8:15 م - ليلى: مرحبا", "\u200f٣١\u200f/١٢\u200f/٢٠٢٥، ٩:٠٥ ص - سامي: أهلا"]);
    expect(found.messages.map(({ at, who }) => [when(at), who])).toEqual([["2025-12-30T20:15", "ليلى"], ["2025-12-31T09:05", "سامي"]]);
    expect(when(parseChat("\u200f[30\u200f/12\u200f/2025, 8:15:00 م] ليلى: \u200eimage omitted", "", none)!.messages[0].at)).toBe("2025-12-30T20:15");
  });
  it("lets people have quotes and words of notices in their names", () => {
    const names = ["Left", 'Juan "El Güero" Ruiz', "Ana left shoe", "Se salió Pepe"];
    const found = chat(names.map((name, at) => `30/12/25, 20:1${at} - ${name}: hola`));
    expect(found.messages.map(({ who }) => who)).toEqual(names);
  });
  it("does not lose a sentence that ends like a missing document", () => {
    const [said, real] = chat(["30/12/25, 20:15 - Ana: I never said document omitted", "30/12/25, 20:16 - Ana: Plan final.pdf • \u200e3 pages \u200edocument omitted"]).messages;
    expect(said).toMatchObject({ kind: "text", text: "I never said document omitted" });
    expect(real).toMatchObject({ kind: "doc", missing: true, text: "Plan final.pdf" });
  });
  it("survives a message made of thousands of marks", () => {
    const [line] = type.lines("*a* ".repeat(12_000), Infinity);
    expect(line.runs[0]).toMatchObject({ text: "a", style: BOLD });
    for (const text of ["*a ".repeat(20_000), "`a ".repeat(20_000), "_*~".repeat(20_000)]) expect(type.lines(text, 40).length).toBeGreaterThan(10);
  });
  it("nests marks and leaves code alone", () => {
    const runs = (text: string) => type.lines(text, 99)[0].runs.map(({ text, style }) => [text, style]);
    expect(runs("_*a* b_")).toEqual([["a", 3], [" b", 2]]);
    expect(runs("```*a*``` *b*")).toEqual([["*a*", 8], [" ", 0], ["b", 1]]);
    expect(runs("*a _b* c_")).toEqual([["a _b", 1], [" c_", 0]]);
  });
  it("measures names with emojis whole", () => {
    expect(type.full("🌵🌵🌵", BOLD)).toBeCloseTo(3.75);
    expect(type.lines("*Ana*", 99, 0)[0].runs[0].text).toBe("*Ana*");
  });
});

describe("ZIP", () => {
  it("does not trust the size that the directory declares", async () => {
    const bytes = zipSync({ "_chat.txt": strToU8("hola ".repeat(100)) });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const list = view.getUint32(bytes.length - 6, true);
    const read = async (size: number) => {
      view.setUint32(list + 24, size, true);
      return (await (await openZip(new Blob([bytes as BlobPart])))[0].bytes()).length;
    };
    expect(await read(20)).toBe(500);
    await expect(read(900)).rejects.toThrow();
  });
  it("reads packed and stored files, whole or only the start", async () => {
    const big = "hola ".repeat(5000);
    const zip = new Blob([zipSync({ "carpeta/_chat.txt": strToU8(big), "José.jpg": [strToU8("abc"), { level: 0 }] }) as BlobPart]);
    const [chat, photo] = await openZip(zip);
    expect(chat.name).toBe("_chat.txt");
    expect(strFromU8(await chat.bytes())).toBe(big);
    expect(strFromU8(await chat.head(7))).toBe("hola ho");
    expect(photo.name).toBe("José.jpg");
    expect(strFromU8(await photo.bytes())).toBe("abc");
    await expect(openZip(new Blob(["no"]))).rejects.toThrow();
  });
});

describe("photos", () => {
  it("knows the size of a turned photo", () => {
    const exif = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const size = [0xff, 0xc0, 0, 17, 8, 0, 50, 0, 100, 3, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(readPhoto(new Uint8Array([0xff, 0xd8, ...size]))).toEqual({ width: 100, height: 50, jpeg: 3 });
    expect(readPhoto(new Uint8Array([0xff, 0xd8, ...exif, ...size]))).toEqual({ width: 50, height: 100, jpeg: 0 });
  });
});

const face = (weight: number) => readFace(new Uint8Array(readFileSync(new URL(`../../../public/fonts/onest-${weight}.ttf`, import.meta.url))));
const faces: [ReturnType<typeof face>, ReturnType<typeof face>] = [face(400), face(700)];
const type = new Typesetter(faces, (text) => [...text].length * 0.6);
const words = (text: string, room = 1000) => type.lines(text, room).map(({ runs }) => runs.map(({ text }) => text));

describe("lines", () => {
  it("fits every line and loses no letters", () => {
    const text = "Una frase con https://ejemplo.com/una-direccion-larguisima_que_no_cabe?a=1 y más 🎉 texto, 你好世界 fin";
    const lines = type.lines(text, 9);
    for (const line of lines) expect(line.width).toBeLessThanOrEqual(9.001);
    const joined = lines.flatMap(({ runs }) => runs.map((run) => run.text)).join("").replace(/\s/g, "");
    expect(joined).toBe(text.replace(/\s/g, ""));
  });
  it("applies WhatsApp's marks but leaves addresses and sums alone", () => {
    expect(type.lines("*hola*, _mundo_", 99)[0].runs.map(({ text, style }) => [text, style])).toEqual([["hola", BOLD], [", ", 0], ["mundo", 2]]);
    expect(words("3*4*5 y a_b_c")).toEqual([["3*4*5 y a_b_c"]]);
    expect(type.lines("ve https://a.mx/_x_y_.", 99)[0].runs[1]).toMatchObject({ text: "https://a.mx/_x_y", url: "https://a.mx/_x_y" });
  });
  it("keeps compound emojis whole", () => {
    expect(words("va 👨‍👩‍👧 ❤ 🇲🇽")).toEqual([["va ", "👨‍👩‍👧", " ", "❤️", " ", "🇲🇽"]]);
    expect(isLarge("😂😂")).toBe(true);
    expect(isLarge("😂 va")).toBe(false);
    expect(isLarge("123")).toBe(false);
  });
  it("writes Arabic from the right", () => expect(type.lines("مرحبا بك", 99)[0].back).toBe(true));
});

const setup: Setup = {
  paper: { width: 612, height: 792 }, size: 10, me: "B", names: true,
  shape: () => ({ width: 3, height: 4 }),
  day: (at) => new Date(at).toISOString().slice(0, 10), time: (at) => new Date(at).toISOString().slice(11, 16),
  label: () => "x", edited: "e", broken: "b", words: { title: "Chat", totals: "2", people: "" },
};

describe("pages and PDF", () => {
  const lines = Array.from({ length: 600 }, (_, n) => `30/12/25, 20:${String(n % 60).padStart(2, "0")} - ${n % 3 ? "A" : "B"}: mensaje ${n} ${"palabra ".repeat(n % 40)}`);
  lines.push(`30/12/25, 21:00 - A: ${"muy largo ".repeat(4000)}`);
  const { messages } = parseChat(lines.join("\n"), "", none)!;
  const pages = layout(messages, type, setup);

  it("places every message once and inside the page", () => {
    const seen = new Map<number, number>();
    for (const { parts } of pages) {
      expect(parts.length).toBeGreaterThan(0);
      let floor = 0;
      for (const { block, from, to, y, height } of parts) {
        expect(y).toBeGreaterThanOrEqual(floor - 0.01);
        floor = y + height;
        expect(floor).toBeLessThanOrEqual(792 - 44 + 0.1);
        if (block.kind === "bubble") seen.set(block.at, (seen.get(block.at) ?? 0) + to - from);
      }
    }
    expect(seen.size).toBe(messages.length);
    const long = pages.flatMap(({ parts }) => parts).find(({ block }) => block.at === messages.length - 1)!.block;
    expect(seen.get(messages.length - 1)).toBe(long.lines.length);
  });

  it("writes a file whose index points at every object", async () => {
    const pdf = new Pdf(faces, () => { throw new Error("no canvas"); });
    pages.slice(0, 3).forEach((page, at) => {
      pdf.mark(`M${at}`);
      pdf.page(612, 792, (pen) => paint(page, at + 1, 3, { messages, setup, theme: THEMES.green, people: new Map(), detail: () => "" }, type, pen));
    });
    const bytes = new Uint8Array(await pdf.finish("Niño (1)", "es").arrayBuffer());
    const text = strFromU8(bytes, true);
    const table = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(table, table + 4)).toBe("xref");
    const entries = [...text.slice(table).matchAll(/^(\d{10}) 00000 n/gm)].map((found) => Number(found[1]));
    entries.forEach((place, at) => expect(text.slice(place, place + 12)).toContain(`${at + 1} 0 obj`));
    const content = /<<\/Filter\/FlateDecode\/Length (\d+)>>stream\n/.exec(text)!;
    const start = content.index + content[0].length;
    expect(strFromU8(inflateSync(bytes.subarray(start + 2, start + Number(content[1]))))).toContain("Tj ET");
  });
});
