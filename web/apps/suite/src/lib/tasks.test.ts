import { describe, expect, it } from "vitest";
import { say } from "./i18n";
import { PAGES } from "./site";
import { fileKind, search, TASKS, tasksFor } from "./tasks";
import { TOOLS } from "./tools";

const es = (query: string) => search(query, say("es")).map((task) => task.id);
const en = (query: string) => search(query, say("en")).map((task) => task.id);

describe("tasks", () => {
  it("belong to a tool and a page that exist", () => {
    for (const task of TASKS) {
      expect(TOOLS.some((tool) => tool.id === task.tool), task.id).toBe(true);
      expect(PAGES[task.page], task.id).toBeDefined();
      expect(task.words, task.id).toMatch(/^[a-z0-9 ]+$/);
    }
    expect(new Set(TASKS.map((task) => task.id)).size).toBe(TASKS.length);
    for (const tool of TOOLS) expect(TASKS.some((task) => task.tool === tool.id), tool.id).toBe(true);
  });
});

describe("search", () => {
  it.each([
    ["comprimir video whatsapp", "video-whatsapp"],
    ["quiero mandar un video pesado por whatsapp", "video-whatsapp"],
    ["quitar fondo", "image-back"],
    ["pasar pdf a word", "pdf-word"],
    ["pdf a jpg", "pdf-jpg"],
    ["pdf escaneado", "pdf-read"],
    ["tachar datos", "pdf-hide"],
    ["numerar paginas", "pdf-number"],
    ["marca de agua pdf", "pdf-water"],
    ["expediente", "pdf-pack"],
    ["papeles para un tramite", "pdf-pack"],
    ["juntar pdf", "pdf-merge"],
    ["foto pasaporte", "image-id"],
    ["heic", "image-jpg"],
    ["contraseña pdf", "pdf-lock"],
    ["desbloquear pdf", "pdf-unlock"],
    ["escanear", "scan-pdf"],
    ["ocr", "scan-text"],
    ["grabar pantalla", "record-screen"],
    ["wifi", "qr-wifi"],
    ["etiquetas", "qr-bulk"],
    ["mp3", "video-sound"],
    ["estado de cuenta bbva a excel", "pdf-bank"],
    ["bank statement to csv", "pdf-bank"],
    ["hacer karaoke", "audio-stems"],
    ["quitar la voz de una cancion", "audio-stems"],
    ["remove vocals", "audio-stems"],
    ["imprimir conversación de whatsapp", "chat-pdf"],
    ["exportar chat whatsapp", "chat-pdf"],
    ["ubicación", "meta-place"],
    ["pasar fotos a la compu", "drop-files"],
    ["transcribir audio", "voice-text"],
    ["pasar nota de voz a texto", "voice-text"],
    ["subtitular video", "voice-video"],
    ["poner subtitulos", "voice-video"],
    ["srt", "voice-srt"],
    ["comprmir pdf", "pdf-compress"],
    ["videos", "video-whatsapp"],
  ])("finds «%s»", (query, id) => expect(es(query)[0]).toBe(id));
  it.each([
    ["merge pdf", "pdf-merge"],
    ["remove background", "image-back"],
    ["trim video", "video-cut"],
    ["redact pdf", "pdf-hide"],
    ["pdf to word", "pdf-word"],
    ["documents for an application", "pdf-pack"],
    ["transcribe interview", "voice-text"],
    ["add captions to video", "voice-video"],
    ["screen recorder", "record-screen"],
    ["compress a video for whatsapp", "video-whatsapp"],
    ["extract text from image", "scan-text"],
  ])("finds “%s” in English", (query, id) => expect(en(query)[0]).toBe(id));
  it("says when there is nothing", () => {
    expect(es("traductor")).toEqual([]);
    expect(es("   ")).toEqual([]);
    expect(es("para")).toEqual([]);
  });
});

describe("files", () => {
  it("offers only what every file allows", () => {
    expect(fileKind({ name: "IMG_1.HEIC", type: "" })).toBe("image");
    expect(fileKind({ name: "a.pdf", type: "" })).toBe("pdf");
    expect(tasksFor([fileKind({ name: "Chat de WhatsApp con Ana.zip", type: "application/zip" })])[0].id).toBe("chat-pdf");
    const both = tasksFor(["pdf", "image"]).map((task) => task.id);
    expect(both).toEqual(["pdf-pack", "drop-files", "meta-see"]);
    expect(tasksFor(["pdf"])[0].tool).toBe("pdf");
    expect(tasksFor([])).toEqual([]);
  });
});
