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
  bulk: {
    en: { path: "/qr/bulk/", title: "Bulk QR code generator and label sheets, free | Holi", description: "Paste a list or open a CSV and get a PDF sheet of QR labels, or a ZIP with every code. Up to 1,000 at a time." },
    es: { path: "/es/qr/lote/", title: "Códigos QR en lote y etiquetas, gratis | Holi", description: "Pega una lista o abre un CSV y obtén una hoja de etiquetas QR en PDF o un ZIP con cada código. Hasta 1,000 a la vez." },
  },
  read: {
    en: { path: "/qr/read/", title: "Read a QR code from an image or camera | Holi", description: "Drop a screenshot, paste an image or use your camera to see what a QR code says before you open it." },
    es: { path: "/es/qr/leer/", title: "Leer un código QR desde una imagen o la cámara | Holi", description: "Suelta una captura, pega una imagen o usa la cámara para saber qué dice un código QR antes de abrirlo." },
  },
  image: {
    en: { path: "/image/", title: "Compress, crop and convert photos, free | Holi", description: "Make JPG, WebP, AVIF, PNG and iPhone HEIC photos lighter, crop them and change their size. Many at once, no sign-up, no limits." },
    es: { path: "/es/image/", title: "Comprimir, recortar y convertir fotos gratis | Holi", description: "Baja el peso de tus fotos JPG, WebP, AVIF, PNG y HEIC de iPhone, recórtalas y cambia su tamaño. Muchas a la vez, sin registro ni límite." },
  },
  metadata: {
    en: { path: "/metadata/", title: "See and remove hidden data from photos and files | Holi", description: "Find the location, author and dates inside your photos, videos, PDFs and Office documents, and download clean copies." },
    es: { path: "/es/metadata/", title: "Ver y quitar los datos ocultos de fotos y archivos | Holi", description: "Descubre la ubicación, el autor y las fechas que guardan tus fotos, videos, PDF y documentos de Office, y descarga copias limpias." },
  },
  pdf: {
    en: { path: "/pdf/", title: "Merge PDF and reorder pages, free | Holi", description: "Join PDFs and photos, drag pages into order, turn, copy or remove them. No sign-up, no watermark, and your files are not uploaded." },
    es: { path: "/es/pdf/", title: "Unir PDF y ordenar páginas gratis | Holi", description: "Junta varios PDF y fotos, arrastra las páginas para ordenarlas, gíralas o quítalas. Sin registro, sin marca de agua y sin subir archivos." },
  },
  pdfPhotos: {
    en: { path: "/pdf/photos/", title: "Photos to PDF: JPG, PNG and HEIC, free | Holi", description: "Turn photos into one PDF in the order you want, on Letter, Legal or A4. JPG photos keep their quality. No sign-up and no uploads." },
    es: { path: "/es/pdf/fotos/", title: "Convertir fotos a PDF gratis: JPG, PNG y HEIC | Holi", description: "Convierte tus fotos en un solo PDF, en el orden que quieras y en carta, oficio o A4. Las JPG no pierden calidad. Sin registro ni subidas." },
  },
  pdfSplit: {
    en: { path: "/pdf/split/", title: "Split a PDF or take out pages, free | Holi", description: "Cut a PDF where you want, every few pages or page by page, and download the parts together. No sign-up, no limits, no uploads." },
    es: { path: "/es/pdf/dividir/", title: "Dividir un PDF o sacar páginas gratis | Holi", description: "Corta un PDF donde quieras, cada tantas páginas o página por página, y descarga las partes juntas. Sin registro, sin límite y sin subirlo." },
  },
  pdfCompress: {
    en: { path: "/pdf/compress/", title: "Compress a PDF to the size you need, free | Holi", description: "Make a PDF lighter or ask for a maximum size in MB. Text stays sharp and you can compare before and after. No sign-up, no uploads." },
    es: { path: "/es/pdf/comprimir/", title: "Comprimir PDF al peso que necesitas, gratis | Holi", description: "Baja el peso de un PDF o pide un máximo en MB. El texto queda nítido y puedes comparar el antes y el después. Sin registro y sin subirlo." },
  },
  pdfSign: {
    en: { path: "/pdf/sign/", title: "Sign a PDF with your handwriting, free | Holi", description: "Draw your signature, type it or use a photo of it, and add dates and text to any PDF. No sign-up, and the file stays on your device." },
    es: { path: "/es/pdf/firmar/", title: "Firmar un PDF con tu firma a mano, gratis | Holi", description: "Dibuja tu firma, escríbela o usa una foto, y agrega fechas y texto a cualquier PDF. Sin registro, y el archivo no sale de tu equipo." },
  },
  pdfLock: {
    en: { path: "/pdf/password/", title: "Add or remove a PDF password, free | Holi", description: "Lock a PDF with a password and AES-256, or save a copy without the password you already know. It all happens on your device." },
    es: { path: "/es/pdf/contrasena/", title: "Poner o quitar contraseña a un PDF, gratis | Holi", description: "Protege un PDF con contraseña y cifrado AES-256, o guarda una copia sin la contraseña que ya conoces. Todo ocurre en tu equipo." },
  },
  pdfBank: {
    en: { path: "/pdf/bank-statement/", title: "Mexican bank statement PDF to Excel or CSV, free | Holi", description: "Turn BBVA, Banorte, Santander, Banamex and HSBC Mexico statements into a spreadsheet and check that the balance adds up. Nothing is uploaded." },
    es: { path: "/es/pdf/estado-de-cuenta/", title: "Estado de cuenta en PDF a Excel o CSV, gratis | Holi", description: "Pasa a Excel tus estados de cuenta de BBVA, Banorte, Santander, Banamex y HSBC, y comprueba que el saldo cuadre. Sin registro y sin subirlos." },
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
export const LANGS: { id: Lang; name: string }[] = [
  { id: "en", name: "English" },
  { id: "es", name: "Español" },
];
export const pathOf = (page: PageId, lang: Lang): string => PAGES[page][lang].path;

export const DONATE = "https://ko-fi.com/holitools";
export const REPORT = "https://github.com/HugoAndresAmayaChairez/holi.tools/issues/new";

export const QR_TABS: [page: PageId, name: Text][] = [
  ["qr", "Crear"],
  ["codes", "Mis códigos"],
  ["bulk", "Lote"],
  ["read", "Leer"],
];

/** Sections of one workspace: they switch without leaving the page, so open files stay. */
export const PDF_TABS: [page: PageId, name: Text, mode: "organize" | "photos" | "split" | "compress" | "sign" | "lock" | "bank"][] = [
  ["pdf", "Organizar", "organize"],
  ["pdfPhotos", "Fotos a PDF", "photos"],
  ["pdfSplit", "Dividir", "split"],
  ["pdfCompress", "Comprimir", "compress"],
  ["pdfSign", "Firmar", "sign"],
  ["pdfLock", "Contraseña", "lock"],
  ["pdfBank", "Banco a Excel", "bank"],
];
