export interface Tool {
  id: string;
  name: string;
  summary: string;
  /** Words people search for, without accents. */
  keywords: string;
  /** Absent while the tool is not part of this site yet. */
  href?: string;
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
    keywords: "qr codigo enlace wifi menu etiqueta lote contacto whatsapp leer escanear",
    href: "/qr/",
    color: "#4b3fd0",
    ink: "#ffffff",
    glyph:
      '<path d="M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h3v3h-3zM16 16h3v3h-3z" fill="currentColor"/>',
  },
  {
    id: "image",
    name: "Image",
    summary: "Comprime, recorta y convierte fotos.",
    keywords: "image imagen foto fotos comprimir recortar convertir girar redimensionar jpg png webp avif peso tamano",
    href: "/image/",
    color: "#e8442e",
    ink: "#17151f",
    glyph:
      '<path d="M4 18l5-7 4 5 3-3 4 5z" fill="currentColor"/><circle cx="16.5" cy="7.5" r="2" fill="currentColor"/>',
  },
  {
    id: "drop",
    name: "Drop",
    summary: "Pasa archivos del celular a la compu, y al revés.",
    keywords: "drop pasar enviar mandar compartir transferir archivos fotos videos celular telefono compu computadora airdrop texto enlace",
    href: "/drop/",
    color: "#0b63b5",
    ink: "#ffffff",
    glyph: '<path d="M20 4 3.500 10.500l6.200 2.300z M20 4l-6.500 16.500-2.500-6.400z" fill="currentColor"/>',
  },
  {
    id: "metadata",
    name: "Metadata",
    summary: "Mira qué revela un archivo y descarga una copia limpia.",
    keywords: "metadata metadatos exif archivo ubicacion gps camara privacidad limpiar quitar autor pdf word video foto",
    href: "/metadata/",
    color: "#ffffff",
    ink: "#17151f",
    glyph:
      '<path fill-rule="evenodd" d="M3.5 12s3.2-5 8.5-5 8.5 5 8.5 5-3.2 5-8.5 5-8.5-5-8.5-5zM12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z" fill="currentColor"/>',
  },
];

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
