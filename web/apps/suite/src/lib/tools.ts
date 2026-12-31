import { carried, PACKS, type Lang, type Text } from "./i18n";
import type { FamilyId } from "./families";
import type { PageId } from "./site";

export interface Tool {
  id: string;
  name: string;
  /** Only when the name is a word that changes with the language. The other languages say theirs in `i18n/<language>/tools.ts`. */
  es?: string;
  summary: Text;
  /** Absent while the tool is not part of this site yet. */
  page?: PageId;
  /** The list that stands for this tool on the home page and the menu. */
  family?: FamilyId;
  color: string;
  ink: string;
  /** Glyph markup for a 24 by 24 box; `currentColor` is the foreground. */
  glyph: string;
}

/** Few on purpose: something new is a task inside one of these unless it works on another kind of thing. */
export const TOOLS: Tool[] = [
  {
    id: "pdf",
    name: "PDF",
    summary: "Une, divide, comprime, firma y protege tus PDF.",
    page: "pdf",
    family: "pdf",
    color: "#0f7a3d",
    ink: "#ffffff",
    glyph:
      '<path d="M8 4.500h7l3.500 3.500v8.500H8z" fill="currentColor"/><path d="M5.500 8v11.500H15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
  },
  {
    id: "image",
    name: "Image",
    summary: "Comprime fotos, quita el fondo y haz fotos para documentos.",
    page: "image",
    family: "image",
    es: "Imagen",
    color: "#e8442e",
    ink: "#17151f",
    glyph:
      '<path d="M4 18l5-7 4 5 3-3 4 5z" fill="currentColor"/><circle cx="16.5" cy="7.5" r="2" fill="currentColor"/>',
  },
  {
    id: "video",
    name: "Video",
    summary: "Comprime, recorta y convierte video y audio.",
    page: "video",
    family: "video",
    color: "#0b63b5",
    ink: "#ffffff",
    glyph:
      '<path d="M4.5 8.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2zM10.2 9.2v5.6l4.6-2.8z" fill="currentColor" fill-rule="evenodd"/>',
  },
  {
    id: "qr",
    name: "QR",
    summary: "Crea códigos con tu estilo y etiquetas en lote.",
    page: "qr",
    color: "#4b3fd0",
    ink: "#ffffff",
    glyph:
      '<path d="M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h3v3h-3zM16 16h3v3h-3z" fill="currentColor"/>',
  },
  {
    id: "invoices",
    name: "Invoices",
    es: "Facturas",
    summary: "Pasa tus facturas XML del SAT a PDF y a un Excel con totales.",
    page: "invoices",
    family: "excel",
    color: "#0f5c4a",
    ink: "#ffffff",
    glyph:
      '<path fill-rule="evenodd" d="M6 3.500h12V20.500l-3-1.800-3 1.800-3-1.800-3 1.800zM8.800 7.300h6.400v1.900H8.800zM8.800 11.300h6.400v1.900H8.800z" fill="currentColor"/>',
  },
  {
    id: "scan",
    name: "Scan",
    es: "Escanear",
    summary: "Convierte fotos de hojas en un PDF limpio y saca el texto.",
    page: "scan",
    color: "#c9efb4",
    ink: "#17151f",
    glyph:
      '<path d="M5 8.5V5h3.5M15.5 5H19v3.5M19 15.5V19h-3.5M8.5 19H5v-3.5M7.5 12h9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    id: "lists",
    name: "Lists",
    es: "Listas",
    family: "excel",
    summary: "Une listas de Excel, quita repetidos y arregla nombres y teléfonos.",
    page: "listClean",
    color: "#2fc6a4",
    ink: "#17151f",
    glyph:
      '<path d="M5 6.500h9M5 12h6M5 17.500h5M13.500 15.500l2.500 2.500 4.500-5.500" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    id: "resume",
    name: "Resume",
    es: "Currículum",
    summary: "Crea tu currículum con diseño y descárgalo en PDF.",
    page: "resume",
    family: "documents",
    color: "#ffd23f",
    ink: "#17151f",
    glyph:
      '<path d="M6 4.500h12v15H6z" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/><circle cx="10" cy="9.300" r="1.900" fill="currentColor"/><path d="M13.500 9h2M9 13.200h6.500M9 16.200h4.500" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round"/>',
  },
  {
    id: "sale",
    name: "Quotes",
    es: "Cotizaciones",
    summary: "Haz cotizaciones, recibos y notas de venta en PDF.",
    page: "quote",
    family: "documents",
    color: "#17514a",
    ink: "#ffffff",
    glyph:
      '<path d="M6 4.500h12v15l-2-1.500-2 1.500-2-1.500-2 1.500-2-1.500-2 1.500z" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/><path d="M9.500 9h5M9.500 12.500h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  },
  {
    id: "chat",
    name: "Chat",
    summary: "Pasa un chat de WhatsApp a PDF, con fotos y emojis.",
    page: "chat",
    color: "#ff9a2e",
    ink: "#17151f",
    glyph:
      '<path d="M7 4.5h10a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-4.5l-4 4v-4H7a3 3 0 0 1-3-3v-5a3 3 0 0 1 3-3z" fill="currentColor"/>',
  },
  {
    id: "record",
    name: "Record",
    es: "Grabar",
    summary: "Graba tu pantalla, tu cámara y tu voz, y recorta al terminar.",
    page: "record",
    color: "#ff7fb2",
    ink: "#17151f",
    glyph:
      '<path fill-rule="evenodd" d="M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zm0 2.4a6.1 6.1 0 1 0 0 12.2 6.1 6.1 0 0 0 0-12.2z" fill="currentColor"/><circle cx="12" cy="12" r="3.7" fill="currentColor"/>',
  },
  {
    id: "voice",
    name: "Transcribe",
    es: "Transcribir",
    summary: "Pasa audio y video a texto y ponle subtítulos.",
    page: "voice",
    color: "#ff9d4d",
    ink: "#17151f",
    glyph: '<path d="M4.500 10.500v3M8.250 7v10M12 9.500v5M15.750 5v14M19.500 10.500v3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  },
  {
    id: "speak",
    name: "Read aloud",
    es: "Leer en voz alta",
    summary: "Escucha un texto o un PDF y descárgalo en MP3.",
    page: "speak",
    family: "audio",
    color: "#7a2e8e",
    ink: "#ffffff",
    glyph: '<path d="M4.500 9.500v5h3.200l4.300 3.800V5.700L7.700 9.500z" fill="currentColor"/><path d="M15 9.200a4 4 0 0 1 0 5.600M17.600 6.600a7.600 7.600 0 0 1 0 10.800" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  },
  {
    id: "zip",
    family: "compress",
    name: "ZIP",
    summary: "Abre ZIP, RAR y 7z sin instalar nada, y comprime archivos.",
    page: "unzip",
    color: "#17788c",
    ink: "#ffffff",
    glyph:
      '<path fill-rule="evenodd" d="M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM12 4v2h2V4zM10 6v2h2V6zM12 8v2h2V8zM10 10v2h2v-2zM10 13.500v3.500h4v-3.500z" fill="currentColor"/>',
  },
  {
    id: "drop",
    name: "Drop",
    summary: "Abre una sala, chatea y pasa archivos de un equipo a otro.",
    page: "drop",
    color: "#9ad4ff",
    ink: "#17151f",
    glyph: '<path d="M20 4 3.500 10.500l6.200 2.300z M20 4l-6.500 16.500-2.500-6.400z" fill="currentColor"/>',
  },
  {
    id: "labels",
    name: "Labels",
    es: "Etiquetas",
    summary: "Pasa una lista a gafetes y etiquetas listos para imprimir.",
    page: "badges",
    family: "documents",
    color: "#00696f",
    ink: "#ffffff",
    glyph:
      '<path fill-rule="evenodd" d="M7 7.500h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zM8 14v2.300h8V14zM8 10.300v1.700h5v-1.700z" fill="currentColor"/><path d="M12 7.500V4" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>',
  },
  {
    id: "compare",
    family: "documents",
    name: "Compare",
    es: "Comparar",
    summary: "Mira qué cambió entre dos versiones de un contrato o un texto.",
    page: "compare",
    color: "#5fd3c4",
    ink: "#17151f",
    glyph: '<path d="M5 9.300h14M5 14.700h14M15.800 4.800 8.200 19.200" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/>',
  },
  {
    id: "metadata",
    name: "Metadata",
    es: "Metadatos",
    summary: "Mira qué revela un archivo y descarga una copia limpia.",
    page: "metadata",
    color: "#ffffff",
    ink: "#17151f",
    glyph:
      '<path fill-rule="evenodd" d="M3.5 12s3.2-5 8.5-5 8.5 5 8.5 5-3.2 5-8.5 5-8.5-5-8.5-5zM12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z" fill="currentColor"/>',
  },
];

export const nameOf = (tool: Tool, lang: Lang): string => (lang === "es" ? tool.es : (PACKS ? PACKS[lang].tools : carried?.tools)?.[tool.id]) || tool.name;

export const plain = (text: string): string =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
