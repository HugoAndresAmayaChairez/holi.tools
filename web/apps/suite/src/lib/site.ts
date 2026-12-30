import type { Lang, Text } from "./i18n";

interface Words {
  path: string;
  title: string;
  description: string;
}
/** Every page, in every language. Menus, canonical links and the sitemap read this list. */
export const PAGES = {
  home: {
    en: { path: "/", title: "Holi: free tools, truly free", description: "Professional tools that run in your browser: QR codes, photos and hidden data. No sign-up, no ads, no watermarks." },
    es: { path: "/es/", title: "Holi: herramientas gratis, de verdad", description: "Herramientas profesionales que funcionan en tu navegador: códigos QR, fotos y datos ocultos. Sin registro, sin anuncios y sin marca de agua." },
  },
  qr: {
    en: { path: "/qr/", title: "Free QR code generator with logo, in your style | Holi", description: "Make QR codes with 16 shapes, a logo, gradients and a frame. Export PNG, SVG or PDF with no sign-up and no limits. They never expire." },
    es: { path: "/es/qr/", title: "Crear códigos QR gratis, con logo y tu estilo | Holi", description: "Crea códigos QR con 16 formas, logo, degradados y marco. Expórtalos en PNG, SVG o PDF sin registro ni límite. No caducan." },
  },
  codes: {
    en: { path: "/qr/codes/", title: "My QR codes | Holi", description: "The QR codes you saved in this browser: find them, sort them into folders and download a backup." },
    es: { path: "/es/qr/codigos/", title: "Mis códigos QR | Holi", description: "Tus códigos QR guardados en este navegador: búscalos, ordénalos en carpetas y descarga un respaldo." },
  },
  pages: {
    en: { path: "/qr/pages/", title: "Link pages, menus and contact cards with a QR code | Holi", description: "Make a page with your links, your menu or your contact details, open it with a QR code and edit it whenever you want. Free, no sign-up." },
    es: { path: "/es/qr/paginas/", title: "Páginas de enlaces, menús y tarjetas con QR | Holi", description: "Crea una página con tus enlaces, tu menú o tus datos de contacto, ábrela con un código QR y edítala cuando quieras. Gratis y sin registro." },
  },
  bulk: {
    en: { path: "/qr/bulk/", title: "Bulk QR code generator and label sheets, free | Holi", description: "Paste a list or open a CSV and get a PDF sheet of QR labels, or a ZIP with every code. Up to 1,000 at a time." },
    es: { path: "/es/qr/lote/", title: "Códigos QR en lote y etiquetas, gratis | Holi", description: "Pega una lista o abre un CSV y obtén una hoja de etiquetas QR en PDF o un ZIP con cada código. Hasta 1,000 a la vez." },
  },
  read: {
    en: { path: "/qr/read/", title: "Read a QR code from an image or camera | Holi", description: "Drop a screenshot, paste an image or use your camera to see what a QR code says before you open it." },
    es: { path: "/es/qr/leer/", title: "Leer un código QR desde una imagen o la cámara | Holi", description: "Suelta una captura, pega una imagen o usa la cámara para saber qué dice un código QR antes de abrirlo." },
  },
  image: {
    en: { path: "/image/", title: "Compress photos and remove backgrounds, free | Holi", description: "Compress, crop and convert JPG, WebP, PNG and HEIC photos, remove the background, blur faces and add a watermark. Many at once, no sign-up." },
    es: { path: "/es/image/", title: "Comprimir fotos y quitar el fondo gratis | Holi", description: "Comprime, recorta y convierte fotos JPG, WebP, PNG y HEIC, quita el fondo, tapa caras y pon marca de agua. Muchas a la vez, sin registro." },
  },
  idphoto: {
    en: { path: "/image/id-photo/", title: "Passport and ID photo maker, free print sheet | Holi", description: "Crop your photo to passport, visa or ID size, with a white background, and get a ready-to-print sheet. It is not uploaded. No sign-up." },
    es: { path: "/es/image/documentos/", title: "Foto infantil, pasaporte y visa gratis en casa | Holi", description: "Haz tu foto infantil, credencial, pasaporte o visa con fondo blanco y a la medida, y descarga la hoja lista para imprimir. Tu foto no se sube." },
  },
  video: {
    en: { path: "/video/", title: "Compress, trim and convert video and audio, free | Holi", description: "Make a video fit in WhatsApp or email, cut it, turn it into a GIF or save its sound as MP3. In your browser, no upload and no watermark." },
    es: { path: "/es/video/", title: "Comprimir, recortar y convertir video y audio | Holi", description: "Haz que un video quepa en WhatsApp o en un correo, recórtalo, conviértelo en GIF o saca su audio en MP3. Gratis, sin subirlo y sin marca de agua." },
  },
  metadata: {
    en: { path: "/metadata/", title: "See and remove hidden data from photos and files | Holi", description: "Find the location, author and dates inside your photos, videos, PDFs and Office documents, and download clean copies." },
    es: { path: "/es/metadata/", title: "Ver y quitar los datos ocultos de fotos y archivos | Holi", description: "Descubre la ubicación, el autor y las fechas que guardan tus fotos, videos, PDF y documentos de Office, y descarga copias limpias." },
  },
  record: {
    en: { path: "/record/", title: "Record your screen, camera and voice, free | Holi", description: "Record your screen with your camera and voice, cut out mistakes and silences, and download MP4 or MP3. No time limit, no watermark, no sign-up." },
    es: { path: "/es/grabar/", title: "Grabar pantalla, cámara y voz gratis | Holi", description: "Graba tu pantalla con tu cámara y tu voz, quita errores y silencios y descárgala en MP4 o MP3. Sin límite de tiempo, marca de agua ni registro." },
  scan: {
    en: { path: "/scan/", title: "Scan documents to PDF with your phone or PC | Holi", description: "Turn photos of paper into a clean PDF: finds the sheet, straightens it, removes shadows and reads the text. No sign-up, no watermark." },
    es: { path: "/es/scan/", title: "Escanear documentos a PDF gratis, sin app | Holi", description: "Convierte fotos de hojas en un PDF limpio: encuentra la hoja, la endereza, quita sombras y saca el texto. Sin registro ni marca de agua." },
  drop: {
    en: { path: "/drop/", title: "Share files and chat between devices, free | Holi", description: "Open a room with a code and a password to chat and pass photos, videos and files straight from one device to another. No sign-up." },
    es: { path: "/es/drop/", title: "Pasar archivos y chatear entre equipos, gratis | Holi", description: "Abre una sala con código y contraseña para chatear y pasar fotos, videos y archivos directo de un equipo a otro. Sin registro." },
  },
  privacy: {
    en: { path: "/privacy/", title: "Privacy | Holi", description: "What Holi does with your files, what stays in your browser and what the server can see." },
    es: { path: "/es/privacidad/", title: "Privacidad | Holi", description: "Qué hace Holi con tus archivos, qué se queda en tu navegador y qué puede ver el servidor." },
  },
  news: {
    en: { path: "/news/", title: "What’s new | Holi", description: "What changed in each version of Holi." },
    es: { path: "/es/novedades/", title: "Novedades | Holi", description: "Qué cambió en cada versión de Holi." },
  },
} as const satisfies Record<string, Record<Lang, Words>>;

export type PageId = keyof typeof PAGES;
/** Editable codes and hosted pages need their server; without its address the site leaves them out. */
export const LIVE = !!(import.meta.env.PUBLIC_QR_API && import.meta.env.PUBLIC_QR_LINKS);
export const PAGE_IDS = (Object.keys(PAGES) as PageId[]).filter((page) => LIVE || page !== "pages");
export const LANGS: { id: Lang; name: string }[] = [
  { id: "en", name: "English" },
  { id: "es", name: "Español" },
];
export const pathOf = (page: PageId, lang: Lang): string => PAGES[page][lang].path;

export const DONATE = "https://ko-fi.com/holitools";
export const REPORT = "https://github.com/HugoAndresAmayaChairez/holi.tools/issues/new";

const TABS: [page: PageId, name: Text][] = [
  ["qr", "Crear"],
  ["codes", "Mis códigos"],
  ["pages", "Páginas"],
  ["bulk", "Lote"],
  ["read", "Leer"],
];

export const IMAGE_TABS: [page: PageId, name: Text][] = [
  ["image", "Editar fotos"],
  ["idphoto", "Para documentos"],
];
export const QR_TABS = TABS.filter(([page]) => PAGE_IDS.includes(page));
