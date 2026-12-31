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
    ["comparar dos contratos", "compare-files"],
    ["que cambió en el documento", "compare-files"],
    ["grabar pantalla", "record-screen"],
    ["wifi", "qr-wifi"],
    ["qr en lote", "qr-bulk"],
    ["hacer gafetes", "badges-list"],
    ["gafetes para evento desde excel", "badges-list"],
    ["credencial escolar", "badges-card"],
    ["etiquetas de precio", "labels-price"],
    ["codigo de barras", "labels-price"],
    ["etiquetas para envios", "labels-address"],
    ["etiquetas con un qr distinto", "labels-qr"],
    ["impresora termica", "labels-roll"],
    ["tarjetas para mesas boda", "labels-place"],
    ["mp3", "video-sound"],
    ["estado de cuenta bbva a excel", "pdf-bank"],
    ["factura xml a pdf", "cfdi-pdf"],
    ["facturas a excel", "cfdi-excel"],
    ["xml del sat a excel", "cfdi-excel"],
    ["bank statement to csv", "pdf-bank"],
    ["hacer karaoke", "audio-stems"],
    ["quitar la voz de una cancion", "audio-stems"],
    ["remove vocals", "audio-stems"],
    ["imprimir conversación de whatsapp", "chat-pdf"],
    ["exportar chat whatsapp", "chat-pdf"],
    ["ubicación", "meta-place"],
    ["pasar fotos a la compu", "drop-files"],
    ["transcribir audio", "voice-text"],
    ["leer en voz alta", "speak-text"],
    ["texto a voz", "speak-text"],
    ["escuchar un pdf", "speak-pdf"],
    ["pdf a mp3", "speak-pdf"],
    ["pasar nota de voz a texto", "voice-text"],
    ["subtitular video", "voice-video"],
    ["poner subtitulos", "voice-video"],
    ["srt", "voice-srt"],
    ["abrir rar", "zip-open"],
    ["descomprimir", "zip-open"],
    ["convertir rar a zip", "zip-convert"],
    ["comprimir carpeta", "zip-make"],
    ["comprimir archivos", "zip-make"],
    ["carpeta con contraseña", "zip-lock"],
    ["dividir archivo en partes", "zip-split"],
    ["comprmir pdf", "pdf-compress"],
    ["videos", "video-whatsapp"],
    ["limpiar lista de excel", "list-clean"],
    ["quitar duplicados excel", "list-dupes"],
    ["juntar archivos de excel", "list-merge"],
    ["comparar dos listas", "list-compare"],
    ["buscarv", "list-compare"],
    ["pasar excel a contactos", "list-contacts"],
    ["currículum", "resume-make"],
    ["hacer mi cv", "resume-make"],
    ["hoja de vida", "resume-make"],
    ["cotización", "sale-quote"],
    ["presupuesto para un cliente", "sale-quote"],
    ["recibo de renta", "sale-receipt"],
    ["nota de venta", "sale-note"],
  ])("finds «%s»", (query, id) => expect(es(query)[0]).toBe(id));
  it.each([
    ["unzip", "zip-open"],
    ["open rar file", "zip-open"],
    ["compress folder", "zip-make"],
    ["merge pdf", "pdf-merge"],
    ["name badges", "badges-list"],
    ["address labels", "labels-address"],
    ["resume builder", "resume-make"],
    ["rent receipt", "sale-receipt"],
    ["estimate", "sale-quote"],
    ["compare two word documents", "compare-files"],
    ["remove background", "image-back"],
    ["trim video", "video-cut"],
    ["remove duplicates excel", "list-dupes"],
    ["merge excel files", "list-merge"],
    ["redact pdf", "pdf-hide"],
    ["pdf to word", "pdf-word"],
    ["documents for an application", "pdf-pack"],
    ["transcribe interview", "voice-text"],
    ["text to speech", "speak-text"],
    ["pdf to audio", "speak-pdf"],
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
    expect(tasksFor([fileKind({ name: "Invitados.xlsx", type: "" })]).map((task) => task.id)).toContain("badges-list");
    expect(tasksFor([fileKind({ name: "clientes.xlsx", type: "" })])[0].tool).toBe("lists");
    expect(tasksFor([fileKind({ name: "Chat de WhatsApp con Ana.zip", type: "application/zip" })])[0].id).toBe("chat-pdf");
    expect(tasksFor([fileKind({ name: "Contrato v1.docx", type: "" }), "pdf"])[0].id).toBe("compare-files");
    const both = tasksFor(["pdf", "image"]).map((task) => task.id);
    expect(both).toEqual(["pdf-pack", "zip-make", "zip-lock", "zip-split", "drop-files", "meta-see"]);
    expect(tasksFor([fileKind({ name: "fotos.part1.rar", type: "" })])[0].id).toBe("zip-open");
    expect(tasksFor([fileKind({ name: "A-1024.xml", type: "text/xml" })])[0].tool).toBe("invoices");
    expect(tasksFor([fileKind({ name: "0A1B2C3D-1111-4222-8333-ABCDEF012345_01.zip", type: "application/zip" })])[0].tool).toBe("invoices");
    expect(tasksFor(["pdf"])[0].tool).toBe("pdf");
    expect(tasksFor([])).toEqual([]);
  });
});
