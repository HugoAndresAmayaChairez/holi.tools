import type { Lang, Text } from "./i18n";
import { has, pathOf, type PageId } from "./site";
import { TASKS, tasksOf, type Task } from "./tasks";
import { nameOf, TOOLS, type Tool } from "./tools";

export type FamilyId = "pdf" | "image" | "video" | "audio" | "documents" | "excel" | "compress" | "convert" | "protect";
/** A page that lists tools. The same tool can be in several, always with the same address. */
export interface Family extends Pick<Tool, "color" | "ink" | "glyph"> {
  id: FamilyId;
  name: Text;
  title: Text;
  summary: Text;
  page: PageId;
}
const look = (id: string) => {
  const { color, ink, glyph } = TOOLS.find((tool) => tool.id === id)!;
  return { color, ink, glyph };
};
const stroke = (path: string) => `<path d="${path}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;

export const FAMILIES: Family[] = [
  { id: "pdf", name: "PDF", title: "¿Qué quieres hacer con tu PDF?", summary: "Une, divide, comprime, firma y protege tus PDF.", page: "pdfAll", ...look("pdf") },
  { id: "image", name: "Imagen", title: "¿Qué quieres hacer con tu foto?", summary: "Comprime fotos, quita el fondo y haz fotos para documentos.", page: "imageAll", ...look("image") },
  { id: "video", name: "Video", title: "¿Qué quieres hacer con tu video?", summary: "Comprime, recorta, subtitula y graba.", page: "videoAll", ...look("video") },
  { id: "audio", name: "Audio", title: "¿Qué quieres hacer con tu audio?", summary: "Pasa a MP3, recorta, separa la voz o pásala a texto.", page: "audioAll", color: "#7a2e8e", ink: "#ffffff", glyph: '<path d="M10 17.500V6.500l8-1.800v10.800" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/><circle cx="7.800" cy="17.300" r="2.500" fill="currentColor"/><circle cx="15.800" cy="15.500" r="2.500" fill="currentColor"/>' },
  { id: "documents", name: "Documentos", title: "¿Qué documento necesitas?", summary: "Escanea, firma, haz gafetes y prepara papeles.", page: "documentsAll", color: "#fff3c4", ink: "#17151f", glyph: stroke("M6.500 4.500h8l3.500 3.500v11.500h-11.500zM9.500 11.500h5M9.500 15.500h5") },
  { id: "excel", name: "Excel", title: "¿Qué quieres hacer con tus datos?", summary: "Limpia, une y compara listas, y pasa estados de cuenta a Excel.", page: "excelAll", color: "#2fc6a4", ink: "#17151f", glyph: stroke("M5 5.500h14v13H5zM5 10h14M5 14.300h14M10.500 5.500v13") },
  { id: "compress", name: "Comprimir", title: "¿Qué quieres comprimir?", summary: "Baja el peso de tus archivos y abre ZIP, RAR y 7z.", page: "compressAll", color: "#17151f", ink: "#ffffff", glyph: stroke("M12 3.500v6M9 7l3 3 3-3M12 20.500v-6M9 17l3-3 3 3M4.500 12h1.500M18 12h1.500") },
  { id: "convert", name: "Convertir", title: "¿Qué quieres convertir?", summary: "Cambia de formato: HEIC, JPG, PDF, MP3, MP4 y Excel.", page: "convertAll", color: "#c7b8ff", ink: "#17151f", glyph: stroke("M5 9h13M14.500 5.500 18 9l-3.500 3.500M19 15.500H6M9.500 12 6 15.500 9.500 19") },
  { id: "protect", name: "Proteger", title: "¿Qué quieres proteger?", summary: "Pon contraseña, tapa datos y quita lo que no se ve.", page: "protectAll", color: "#b5123f", ink: "#ffffff", glyph: '<path d="M12 3.500l7 2.500v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6z" fill="currentColor"/>' },
];
export const tasksIn = (id: FamilyId, lang: Lang = "es"): Task[] => tasksOf(lang).filter((task) => task.families.includes(id));
/** Families and the tools that stand alone: what the home page and the menu show. */
export const shelf = (lang: Lang, t: (text: Text) => string) => [
  ...FAMILIES.map((family) => ({ id: family.id as string, look: family, name: t(family.name), summary: family.summary, href: pathOf(family.page, lang), tasks: tasksIn(family.id, lang) })),
  ...TOOLS.filter((tool) => tool.page && has(tool.page, lang) && !tool.family).map((tool) => ({ id: tool.id, look: tool, name: nameOf(tool, lang), summary: tool.summary, href: pathOf(tool.page!, lang), tasks: tasksOf(lang).filter((task) => task.tool === tool.id) })),
];
/** Where "back" goes from a page: the list someone came from, if this page is in it, or its main one. */
export function familyOf(page: PageId, from?: string | null): Family | undefined {
  return listOf(TASKS.filter((task) => task.page === page), from);
}
/** The same for tasks with a page of their own. */
export function listOf(here: Task[], from?: string | null): Family | undefined {
  const id = here.some((task) => task.families.some((family) => family === from)) ? from : here[0]?.families[0];
  return FAMILIES.find((family) => family.id === id);
}
