import type { Lang, Text } from "./i18n";
import type { PageId } from "./site";

export interface Tool {
  id: string;
  name: string;
  /** Only when the name is a word that changes with the language. */
  es?: string;
  summary: Text;
  /** Words people search for in every language, without accents. */
  keywords: string;
  /** Absent while the tool is not part of this site yet. */
  page?: PageId;
  color: string;
  ink: string;
  /** Glyph markup for a 24 by 24 box; `currentColor` is the foreground. */
  glyph: string;
}

export const TOOLS: Tool[] = [
  {
    id: "qr",
    name: "QR",
    summary: "Crea códigos con tu estilo y etiquetas en lote.",
    keywords: "qr codigo enlace wifi menu etiqueta lote contacto whatsapp leer escanear editable dinamico pagina linktree tarjeta code link label bulk contact read scan editable dynamic page",
    page: "qr",
    color: "#4b3fd0",
    ink: "#ffffff",
    glyph:
      '<path d="M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h3v3h-3zM16 16h3v3h-3z" fill="currentColor"/>',
  },
  {
    id: "image",
    name: "Image",
    summary: "Comprime fotos, quita el fondo y haz fotos para documentos.",
    keywords: "image imagen foto fotos comprimir recortar convertir girar redimensionar jpg png webp avif heic peso tamano photo picture compress crop convert resize rotate quitar fondo marca agua tapar cara infantil pasaporte visa documento credencial background remove watermark blur face passport id",
    page: "image",
    color: "#e8442e",
    ink: "#17151f",
    glyph:
      '<path d="M4 18l5-7 4 5 3-3 4 5z" fill="currentColor"/><circle cx="16.5" cy="7.5" r="2" fill="currentColor"/>',
  },
  {
    id: "video",
    name: "Video",
    summary: "Comprime, recorta y convierte video y audio.",
    keywords: "video audio musica sonido cancion comprimir recortar cortar convertir whatsapp gif mp4 mov webm mkv mp3 m4a wav ogg extraer voz ringtone tono peso music sound song compress trim cut convert extract voice",
    page: "video",
    color: "#0b63b5",
    ink: "#ffffff",
    glyph:
      '<path d="M4.5 8.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2zM10.2 9.2v5.6l4.6-2.8z" fill="currentColor" fill-rule="evenodd"/>',
    id: "drop",
    name: "Drop",
    summary: "Abre una sala, chatea y pasa archivos de un equipo a otro.",
    keywords: "drop pasar enviar mandar compartir transferir archivos fotos videos celular telefono compu computadora airdrop pairdrop sala chat texto enlace share send transfer files photos phone computer room",
    page: "drop",
    color: "#0b63b5",
    ink: "#ffffff",
    glyph: '<path d="M20 4 3.500 10.500l6.200 2.300z M20 4l-6.500 16.500-2.500-6.400z" fill="currentColor"/>',
    id: "pdf",
    name: "PDF",
    summary: "Une, divide, comprime, firma y protege tus PDF.",
    keywords: "pdf unir juntar combinar dividir separar cortar ordenar girar paginas comprimir peso firmar firma contrasena proteger desbloquear fotos jpg convertir documento merge join split reorder rotate pages compress sign signature password lock unlock photos document",
    page: "pdf",
    color: "#0f7a3d",
    ink: "#ffffff",
    glyph:
      '<path d="M8 4.500h7l3.500 3.500v8.500H8z" fill="currentColor"/><path d="M5.500 8v11.500H15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>',
  },
  {
    id: "metadata",
    name: "Metadata",
    summary: "Mira qué revela un archivo y descarga una copia limpia.",
    keywords: "metadata metadatos exif archivo ubicacion gps camara privacidad limpiar quitar autor pdf word video foto file location camera privacy clean remove author",
    page: "metadata",
    color: "#ffffff",
    ink: "#17151f",
    glyph:
      '<path fill-rule="evenodd" d="M3.5 12s3.2-5 8.5-5 8.5 5 8.5 5-3.2 5-8.5 5-8.5-5-8.5-5zM12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z" fill="currentColor"/>',
  },
  {
    id: "record",
    name: "Record",
    es: "Grabar",
    summary: "Graba tu pantalla, tu cámara y tu voz, y recorta al terminar.",
    keywords: "record grabar grabadora pantalla camara voz video audio microfono recortar silencios tutorial clase nota podcast screen recorder camera voice webcam mic trim capture",
    page: "record",
    color: "#ff7fb2",
    ink: "#17151f",
    glyph:
      '<path fill-rule="evenodd" d="M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zm0 2.4a6.1 6.1 0 1 0 0 12.2 6.1 6.1 0 0 0 0-12.2z" fill="currentColor"/><circle cx="12" cy="12" r="3.7" fill="currentColor"/>',
    id: "scan",
    name: "Scan",
    summary: "Convierte fotos de hojas en un PDF limpio y saca el texto.",
    keywords: "scan escanear escaner digitalizar documento documentos hoja hojas papel recibo factura credencial ine pdf ocr texto foto camara sombras scanner document documents paper receipt sheet text photo camera",
    page: "scan",
    color: "#0f7a3d",
    ink: "#ffffff",
    glyph:
      '<path d="M5 8.5V5h3.5M15.5 5H19v3.5M19 15.5V19h-3.5M8.5 19H5v-3.5M7.5 12h9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  },
];

export const nameOf = (tool: Tool, lang: Lang): string => (lang === "es" && tool.es) || tool.name;

export const plain = (text: string): string =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** Every word typed must start a word of the tool's name or keywords. */
export function matches(tool: Pick<Tool, "name" | "keywords">, query: string): boolean {
  const words = `${plain(tool.name)} ${tool.keywords}`.split(" ");
  return plain(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => words.some((word) => word.startsWith(part)));
}
