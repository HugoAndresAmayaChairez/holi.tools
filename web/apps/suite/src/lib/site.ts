import { carried, PACKS, type Lang, type Text } from "./i18n";
import { AGENTS, LIVE } from "./flags";
import { LANGS } from "./i18n/langs";

export { LANGS };
export { ACCOUNT_PREVIEW, AGENTS, DROP_TURN, LIVE } from "./flags";

export interface Words {
  path: string;
  title: string;
  description: string;
}
/** A page that is not in `PAGES`: one task, or a guide. A guide may exist in one language only. */
export interface Meta {
  paths: Partial<Record<Lang, string>>;
  title: string;
  description: string;
  /** Only for guides, as year-month-day. */
  date?: string;
  updated?: string;
  trail?: { name: string; path: string }[];
}
/**
 * Every page, in the two first languages. The others say theirs in `i18n/<language>/pages.ts` and may leave some out.
 * Menus, canonical links and the sitemap read this list through `pageOf`, `has` and `pathOf`.
 */
export const PAGES = {
  home: {
    en: { path: "/", title: "Holi: free tools, truly free", description: "Free tools that work in your browser: PDF, photos, video, scanning, recording and QR codes. No sign-up, no ads, no watermarks." },
    es: { path: "/es/", title: "Holi: herramientas gratis, de verdad", description: "Herramientas gratis en tu navegador: PDF, fotos, video, escáner, grabadora y códigos QR. Sin registro, sin anuncios y sin marca de agua." },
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
    en: { path: "/image/edit/", title: "Compress photos and remove backgrounds, free | Holi", description: "Compress, crop and convert JPG, WebP, PNG and HEIC photos, remove the background, blur faces and add a watermark. Many at once, no sign-up." },
    es: { path: "/es/imagen/editar/", title: "Comprimir fotos y quitar el fondo gratis | Holi", description: "Comprime, recorta y convierte fotos JPG, WebP, PNG y HEIC, quita el fondo, tapa caras y pon marca de agua. Muchas a la vez, sin registro." },
  },
  idphoto: {
    en: { path: "/image/id-photo/", title: "Passport and ID photo maker, free print sheet | Holi", description: "Crop your photo to passport, visa or ID size, with a white background, and get a ready-to-print sheet. It is not uploaded. No sign-up." },
    es: { path: "/es/imagen/documentos/", title: "Foto infantil, pasaporte y visa gratis en casa | Holi", description: "Haz tu foto infantil, credencial, pasaporte o visa con fondo blanco y a la medida, y descarga la hoja lista para imprimir. Tu foto no se sube." },
  },
  video: {
    en: { path: "/video/edit/", title: "Compress, trim and convert video and audio, free | Holi", description: "Make a video fit in WhatsApp or email, cut it, turn it into a GIF or save its sound as MP3. In your browser, no upload and no watermark." },
    es: { path: "/es/video/editar/", title: "Comprimir, recortar y convertir video y audio | Holi", description: "Haz que un video quepa en WhatsApp o en un correo, recórtalo, conviértelo en GIF o saca su audio en MP3. Gratis, sin subirlo y sin marca de agua." },
  },
  compare: {
    en: { path: "/documents/compare/", title: "Compare two Word or PDF documents online, free | Holi", description: "See what changed between two versions of a contract or text: words, amounts, dates and moved clauses. Save it as PDF or Word. No upload." },
    es: { path: "/es/documentos/comparar/", title: "Comparar dos documentos Word o PDF gratis | Holi", description: "Mira qué cambió entre dos versiones de un contrato: palabras, montos, fechas y cláusulas movidas. Guárdalo en PDF o Word. Sin subirlo." },
  },
  metadata: {
    en: { path: "/metadata/", title: "See and remove hidden data from photos and files | Holi", description: "Find the location, author and dates inside your photos, videos, PDFs and Office documents, and download clean copies." },
    es: { path: "/es/metadatos/", title: "Ver y quitar los datos ocultos de fotos y archivos | Holi", description: "Descubre la ubicación, el autor y las fechas que guardan tus fotos, videos, PDF y documentos de Office, y descarga copias limpias." },
  },
  record: {
    en: { path: "/record/", title: "Record your screen, camera and voice, free | Holi", description: "Record your screen with your camera and voice, cut out mistakes and silences, and download MP4 or MP3. No time limit, no watermark, no sign-up." },
    es: { path: "/es/grabar/", title: "Grabar pantalla, cámara y voz gratis | Holi", description: "Graba tu pantalla con tu cámara y tu voz, quita errores y silencios y descárgala en MP4 o MP3. Sin límite de tiempo, marca de agua ni registro." },
  },
  scan: {
    en: { path: "/scan/", title: "Scan documents to PDF with your phone or PC | Holi", description: "Turn photos of paper into a clean PDF: finds the sheet, straightens it, removes shadows and reads the text. No sign-up, no watermark." },
    es: { path: "/es/escanear/", title: "Escanear documentos a PDF gratis, sin app | Holi", description: "Convierte fotos de hojas en un PDF limpio: encuentra la hoja, la endereza, quita sombras y saca el texto. Sin registro ni marca de agua." },
  },
  voice: {
    en: { path: "/transcribe/", title: "Transcribe audio and add subtitles to video, free | Holi", description: "Turn interviews, classes, voice notes and videos into text. Save TXT, SRT or VTT, or put the subtitles on your video. No watermark, no upload." },
    es: { path: "/es/transcribir/", title: "Transcribir audio a texto y poner subtítulos gratis | Holi", description: "Pasa a texto entrevistas, clases, notas de voz y videos. Descarga TXT, SRT o VTT, o pega los subtítulos a tu video. Sin marca de agua y sin subirlo." },
  },
  speak: {
    en: { path: "/audio/read-aloud/", title: "Text to speech: read text and PDF aloud, free | Holi", description: "Listen to a text, a PDF or a Word file with natural voices in Spanish or English, and save it as MP3. No sign-up, no character limit, no upload." },
    es: { path: "/es/audio/leer-texto/", title: "Texto a voz: leer textos y PDF en voz alta gratis | Holi", description: "Escucha un texto, un PDF o un Word con voces naturales en español latino y descárgalo en MP3. Sin registro, sin límite de letras y sin subirlo." },
  },
  drop: {
    en: { path: "/drop/", title: "Share files and chat between devices, free | Holi", description: "Open a room with a code and a password to chat and pass photos, videos and files straight from one device to another. No sign-up." },
    es: { path: "/es/drop/", title: "Pasar archivos y chatear entre equipos, gratis | Holi", description: "Abre una sala con código y contraseña para chatear y pasar fotos, videos y archivos directo de un equipo a otro. Sin registro." },
  },
  pdf: {
    en: { path: "/pdf/merge/", title: "Merge PDF and reorder pages, free | Holi", description: "Join PDFs and photos, drag pages into order, turn, copy or remove them. No sign-up, no watermark, and your files are not uploaded." },
    es: { path: "/es/pdf/unir/", title: "Unir PDF y ordenar páginas gratis | Holi", description: "Junta varios PDF y fotos, arrastra las páginas para ordenarlas, gíralas o quítalas. Sin registro, sin marca de agua y sin subir archivos." },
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
  chat: {
    en: { path: "/chat/", title: "WhatsApp chat to PDF with photos, free | Holi", description: "Open the ZIP that WhatsApp exports and get a PDF with bubbles, photos and emojis. Pick the dates. Long chats, no sign-up, no upload." },
    es: { path: "/es/chat/", title: "Pasar un chat de WhatsApp a PDF con fotos | Holi", description: "Abre el ZIP que exporta WhatsApp y obtén un PDF con burbujas, fotos y emojis. Elige las fechas. Chats largos, sin registro y sin subirlo." },
  },
  all: {
    en: { path: "/all/", title: "Everything you can do, free | Holi", description: "The full list of what Holi does with your PDFs, photos, videos, recordings and QR codes. Free, with no sign-up and no watermark." },
    es: { path: "/es/todo/", title: "Todo lo que puedes hacer gratis | Holi", description: "La lista completa de lo que Holi hace con tus PDF, fotos, videos, grabaciones y códigos QR. Gratis, sin registro y sin marca de agua." },
  },
  pdfHide: {
    en: { path: "/pdf/redact/", title: "Redact a PDF for real, free | Holi", description: "Black out names, emails, phones and account numbers in a PDF. What you cover is deleted, not just hidden. No sign-up and no uploads." },
    es: { path: "/es/pdf/tachar/", title: "Tachar datos de un PDF de verdad, gratis | Holi", description: "Tapa nombres, correos, teléfonos, CURP o cuentas en un PDF. Lo que tapas se borra del archivo, no solo se esconde. Sin registro y sin subirlo." },
  },
  pdfWord: {
    en: { path: "/pdf/to-word/", title: "PDF to Word you can edit, free | Holi", description: "Turn a PDF into a Word document with its paragraphs, tables and pictures. It also reads scans. No sign-up, no limits and no uploads." },
    es: { path: "/es/pdf/a-word/", title: "Convertir PDF a Word editable, gratis | Holi", description: "Pasa un PDF a Word con sus párrafos, tablas e imágenes. También lee hojas escaneadas. Sin registro, sin límite y sin subir tu archivo." },
  },
  pdfJpg: {
    en: { path: "/pdf/to-jpg/", title: "PDF to JPG or PNG, free | Holi", description: "Save each page of a PDF as a JPG or PNG picture, for screen or for print, and download them all together. No sign-up and no uploads." },
    es: { path: "/es/pdf/a-jpg/", title: "Convertir PDF a JPG o PNG, gratis | Holi", description: "Guarda cada página de un PDF como imagen JPG o PNG, para pantalla o para imprimir, y descárgalas juntas. Sin registro y sin subirlo." },
  },
  pdfRead: {
    en: { path: "/pdf/ocr/", title: "OCR: make a scanned PDF searchable, free | Holi", description: "Read the text in a scanned PDF so you can search and copy it, or save it as plain text. In English and Spanish, on your own device." },
    es: { path: "/es/pdf/leer/", title: "Leer un PDF escaneado (OCR), gratis | Holi", description: "Saca el texto de un PDF escaneado para buscarlo y copiarlo, o guárdalo aparte. En español e inglés, en tu equipo y sin subir nada." },
  },
  pdfNumber: {
    en: { path: "/pdf/page-numbers/", title: "Add page numbers to a PDF, free | Holi", description: "Number the pages of a PDF where you want and starting from the number you want, and skip the cover. No sign-up, no watermark, no uploads." },
    es: { path: "/es/pdf/numerar/", title: "Numerar las páginas de un PDF, gratis | Holi", description: "Pon números a las páginas de un PDF en el lugar y desde el número que quieras, sin contar la portada. Sin registro y sin subirlo." },
  },
  pdfWater: {
    en: { path: "/pdf/watermark/", title: "Add a watermark to a PDF, free | Holi", description: "Write DRAFT, COPY or your own text across every page, or use your logo. Choose its size, colour and strength. No sign-up and no uploads." },
    es: { path: "/es/pdf/marca-de-agua/", title: "Poner marca de agua a un PDF, gratis | Holi", description: "Escribe COPIA, BORRADOR o para qué trámite es en todas las páginas, o usa tu logo. Elige tamaño, color y fuerza. Sin registro ni subidas." },
  },
  pdfPack: {
    en: { path: "/pdf/application/", title: "Put your documents in one PDF for an application | Holi", description: "Join photos and PDFs in the order you were asked for, in one PDF under the size limit. Add a cover list and page numbers. Nothing is uploaded." },
    es: { path: "/es/pdf/tramite/", title: "Juntar documentos para un trámite en un PDF | Holi", description: "Une fotos y PDF en el orden que te piden, en un solo PDF con el peso máximo que elijas. Con portada y hojas numeradas. Sin subir tus papeles." },
  },
  pdfBank: {
    en: { path: "/pdf/bank-statement/", title: "Mexican bank statement PDF to Excel or CSV, free | Holi", description: "Turn BBVA, Banorte, Santander, Banamex and HSBC Mexico statements into a spreadsheet and check that the balance adds up. Nothing is uploaded." },
    es: { path: "/es/pdf/estado-de-cuenta/", title: "Estado de cuenta en PDF a Excel o CSV, gratis | Holi", description: "Pasa a Excel tus estados de cuenta de BBVA, Banorte, Santander, Banamex y HSBC, y comprueba que el saldo cuadre. Sin registro y sin subirlos." },
  },
  zip: {
    en: { path: "/compress/zip/", title: "Make a ZIP or 7z, with a password if you want | Holi", description: "Put files and folders in one ZIP or 7z, lock it with AES-256 or split it in parts. Free, in your browser, with no sign-up and no upload." },
    es: { path: "/es/comprimir/zip/", title: "Crear un ZIP o 7z, con contraseña si quieres | Holi", description: "Junta archivos y carpetas en un ZIP o 7z, ponle contraseña AES-256 o divídelo en partes. Gratis, en tu navegador, sin registro y sin subirlos." },
  },
  unzip: {
    en: { path: "/compress/open/", title: "Open RAR, ZIP and 7z files online, free | Holi", description: "See what is inside a RAR, ZIP, 7z or ISO, take out only what you need or everything. Works with passwords and parts. Nothing to install or upload." },
    es: { path: "/es/comprimir/abrir/", title: "Abrir archivos RAR, ZIP y 7z gratis, sin instalar | Holi", description: "Mira qué trae un RAR, ZIP, 7z o ISO y saca solo lo que necesitas o todo. Abre los que tienen contraseña o partes. Sin instalar nada y sin subirlos." },
  },
  guides: {
    en: { path: "/guides/", title: "Guides: how to do everyday things | Holi", description: "Short guides to send long videos, make ID photos, scan paper, save WhatsApp chats and more, each with a free tool ready to use." },
    es: { path: "/es/guias/", title: "Guías: cómo hacer lo de todos los días | Holi", description: "Guías cortas para enviar videos largos, hacer tu foto infantil, escanear hojas, guardar chats y más, con la herramienta gratis lista." },
  },
  /* Families: pages that list tools. A tool has one address and can be listed in several (families.ts). */
  pdfAll: {
    en: { path: "/pdf/", title: "PDF tools: merge, compress, sign and more, free | Holi", description: "Merge, split, compress, sign, lock and convert PDFs in your browser. Drop a file and pick what to do. No sign-up, no watermark." },
    es: { path: "/es/pdf/", title: "Herramientas PDF gratis: unir, comprimir y firmar | Holi", description: "Une, divide, comprime, firma, protege y convierte PDF en tu navegador. Suelta un archivo y elige qué hacer. Sin registro ni marca de agua." },
  },
  imageAll: {
    en: { path: "/image/", title: "Image tools: compress, crop, remove background | Holi", description: "Compress, crop and convert photos, remove the background, cover faces, add a watermark or make an ID photo. Free, with no sign-up." },
    es: { path: "/es/imagen/", title: "Herramientas para fotos: comprimir y quitar fondo | Holi", description: "Comprime, recorta y convierte fotos, quita el fondo, tapa caras, pon marca de agua o haz tu foto infantil. Gratis y sin registro." },
  },
  videoAll: {
    en: { path: "/video/", title: "Video tools: compress, trim, GIF and subtitles | Holi", description: "Compress a video for WhatsApp, trim it, turn it into a GIF, save its sound, add subtitles or record your screen. Free, no watermark." },
    es: { path: "/es/video/", title: "Herramientas de video: comprimir, recortar y GIF | Holi", description: "Comprime un video para WhatsApp, recórtalo, conviértelo en GIF, saca su audio, ponle subtítulos o graba tu pantalla. Sin marca de agua." },
  },
  audioAll: {
    en: { path: "/audio/", title: "Audio tools: MP3, trim, transcribe, split vocals | Holi", description: "Convert audio to MP3, trim a song, split vocals from music, turn speech into text or record your voice. Free, in your browser." },
    es: { path: "/es/audio/", title: "Herramientas de audio: MP3, recortar, transcribir | Holi", description: "Convierte audios a MP3, recorta canciones, separa la voz de la música, pasa voz a texto o graba tu voz. Gratis y en tu navegador." },
  },
  documentsAll: {
    en: { path: "/documents/", title: "Document tools: resumes, quotes and scans, free | Holi", description: "Make a resume, quotes, receipts and badges, scan paper with your phone, copy its text, sign and prepare ID photos. Free, with no sign-up." },
    es: { path: "/es/documentos/", title: "Herramientas para documentos y trámites, gratis | Holi", description: "Haz tu currículum, cotizaciones, recibos y gafetes, escanea hojas con tu celular, firma y prepara fotos para trámites. Gratis y sin registro." },
  },
  listClean: {
    en: { path: "/excel/clean-list/", title: "Clean an Excel list and remove duplicates, free | Holi", description: "Fix names, phones, emails and dates, remove duplicates and see every change. Opens Excel and CSV. In your browser, no sign-up." },
    es: { path: "/es/excel/limpiar-lista/", title: "Limpiar listas de Excel y quitar duplicados gratis | Holi", description: "Arregla nombres, teléfonos, correos y fechas, quita repetidos y mira cada cambio. Abre Excel y CSV, en tu navegador y sin registro." },
  },
  listMerge: {
    en: { path: "/excel/merge-lists/", title: "Merge Excel and CSV files into one list, free | Holi", description: "Join several Excel or CSV files and sheets even if their columns differ, remove duplicates and download one list. Nothing is uploaded." },
    es: { path: "/es/excel/unir-listas/", title: "Unir archivos de Excel o CSV en una lista gratis | Holi", description: "Junta varios archivos y hojas de Excel o CSV aunque sus columnas cambien, quita repetidos y descarga una sola lista. Sin subir tus datos." },
  },
  listCompare: {
    en: { path: "/excel/compare-lists/", title: "Compare two Excel lists: matches and missing | Holi", description: "Find which rows are in both lists, which are missing, and bring data from one to the other without formulas. Free, for Excel and CSV." },
    es: { path: "/es/excel/comparar-listas/", title: "Comparar dos listas de Excel gratis, sin fórmulas | Holi", description: "Mira qué renglones están en ambas listas y cuáles faltan, y pasa datos de una a otra sin BUSCARV. Gratis, con Excel y CSV." },
  },
  listContacts: {
    en: { path: "/excel/to-contacts/", title: "Excel to phone contacts (VCF), free | Holi", description: "Turn an Excel or CSV list into a VCF file and add everyone to your iPhone, Android or Google Contacts at once. Nothing is uploaded." },
    es: { path: "/es/excel/a-contactos/", title: "Pasar contactos de Excel a tu celular (VCF) | Holi", description: "Convierte una lista de Excel o CSV en un archivo VCF y agrega a todos a tu iPhone, Android o Google Contactos de una vez. Sin subirla." },
  },
  resume: {
    en: { path: "/documents/resume/", title: "Free resume builder: PDF, no watermark, no sign-up | Holi", description: "Write your resume, pick one of six designs and download a PDF with real text. It fits itself to the page. Free, no sign-up, no watermark." },
    es: { path: "/es/documentos/curriculum/", title: "Hacer un currículum en PDF gratis y sin registro | Holi", description: "Escribe tus datos, elige entre seis diseños y descarga tu currículum en PDF. Se acomoda solo a la hoja. Gratis, sin registro ni marca de agua." },
  },
  quote: {
    en: { path: "/documents/quote/", title: "Free quote maker: PDF with your logo | Holi", description: "Make a quote with your logo, items, discount and tax, and download the PDF. It remembers your business and numbers the next one. No sign-up." },
    es: { path: "/es/documentos/cotizacion/", title: "Hacer una cotización en PDF gratis, con tu logo | Holi", description: "Haz una cotización con tu logo, conceptos, descuento e IVA, y descárgala en PDF. Recuerda tu negocio y numera la siguiente. Sin registro." },
  },
  receipt: {
    en: { path: "/documents/receipt/", title: "Free receipt maker: printable PDF | Holi", description: "Make a payment receipt with the amount in words and space to sign, and download the PDF. For rent, deposits and services. No sign-up." },
    es: { path: "/es/documentos/recibo/", title: "Hacer un recibo de pago en PDF gratis | Holi", description: "Haz un recibo de pago o de renta con la cantidad en letra y espacio para firmar, y descárgalo en PDF. Gratis, sin registro ni marca de agua." },
  },
  salesNote: {
    en: { path: "/documents/sales-note/", title: "Free sales note maker: PDF with your logo | Holi", description: "Make a sales note on half a letter page with your logo, items and total in words, and download the PDF. Free, with no sign-up." },
    es: { path: "/es/documentos/nota-de-venta/", title: "Hacer una nota de venta en PDF gratis | Holi", description: "Haz una nota de venta en media carta con tu logo, conceptos y total en letra, y descárgala en PDF. Gratis, sin registro ni marca de agua." },
  },
  invoices: {
    en: { path: "/excel/cfdi-invoices/", title: "Mexican CFDI invoices: XML to PDF and Excel, free | Holi", description: "Drop your SAT XML files or ZIP and get every PDF and an Excel with totals, VAT by month and what is still owed. No limit, no uploads." },
    es: { path: "/es/excel/facturas-cfdi/", title: "Facturas XML a PDF y Excel gratis (CFDI) | Holi", description: "Suelta tus XML o el ZIP del SAT y obtén los PDF y un Excel con totales, IVA por mes y saldos por cobrar. Sin límite, sin registro y sin subirlos." },
  },
  excelAll: {
    en: { path: "/excel/", title: "Tools that go to or from Excel, free | Holi", description: "Clean, merge and compare lists, and turn bank statements and XML invoices into a spreadsheet. In your browser, with no sign-up." },
    es: { path: "/es/excel/", title: "Herramientas para Excel gratis | Holi", description: "Limpia, une y compara listas, y pasa estados de cuenta y facturas XML a Excel. En tu navegador, sin registro y sin subir tus datos." },
  },
  compressAll: {
    en: { path: "/compress/", title: "Compress PDFs, photos, videos and files, free | Holi", description: "Make a PDF, a photo or a video lighter for WhatsApp or email, make a ZIP, or open a RAR or 7z. Drop your file and pick. No sign-up, no watermark." },
    es: { path: "/es/comprimir/", title: "Comprimir archivos gratis: PDF, fotos, videos y ZIP | Holi", description: "Baja el peso de un PDF, una foto o un video para WhatsApp o un trámite, crea un ZIP o abre un RAR o 7z. Suelta tu archivo y elige. Sin registro." },
  },
  convertAll: {
    en: { path: "/convert/", title: "Convert files free: PDF, JPG, MP3, MP4, Excel | Holi", description: "HEIC to JPG, photos to PDF, video to MP3 or GIF, audio to text and bank statements to Excel. Free, in your browser, no sign-up." },
    es: { path: "/es/convertir/", title: "Convertir archivos gratis: PDF, JPG, MP3, MP4 y Excel | Holi", description: "HEIC a JPG, fotos a PDF, video a MP3 o GIF, audio a texto y estados de cuenta a Excel. Gratis, en tu navegador y sin registro." },
  },
  protectAll: {
    en: { path: "/protect/", title: "Protect your files: password, hidden data, watermark | Holi", description: "Lock a PDF, cover faces and data, add a watermark and remove the location from your photos before you share them. Free, no uploads." },
    es: { path: "/es/proteger/", title: "Proteger archivos: contraseña, datos ocultos y marca | Holi", description: "Pon contraseña a un PDF, tapa caras y datos, agrega marca de agua y quita la ubicación de tus fotos antes de compartirlas. Sin subirlas." },
  },
  badges: {
    en: { path: "/documents/badges/", title: "Name badge maker from Excel, free to print | Holi", description: "Turn a list into printable name badges with your design, photos and a QR code on each one. Ready-to-print PDF. No sign-up, no watermark." },
    es: { path: "/es/documentos/gafetes/", title: "Hacer gafetes desde Excel, gratis para imprimir | Holi", description: "Convierte una lista en gafetes con tu diseño, foto y un código QR en cada uno. PDF listo para imprimir, sin registro y sin marca de agua." },
  },
  labels: {
    en: { path: "/documents/labels/", title: "Print labels from Excel: address, price, barcode | Holi", description: "Turn a list into sheets of labels with prices, addresses, QR codes or barcodes. Avery sizes, plain paper and label printers. Free, no sign-up." },
    es: { path: "/es/documentos/etiquetas/", title: "Hacer etiquetas desde Excel gratis, con código | Holi", description: "Pasa una lista a etiquetas con precio, dirección, QR o código de barras. Medidas Avery, papel normal e impresora de etiquetas. Sin registro." },
  },
  agents: {
    en: { path: "/agents/", title: "QR codes from Claude, ChatGPT and other agents | Holi", description: "Connect Holi to your AI assistant with MCP: ask it for editable QR codes, menus and link pages, and see how many people open them. Free." },
    es: { path: "/es/agentes/", title: "Códigos QR desde Claude, ChatGPT y otros agentes | Holi", description: "Conecta Holi con tu asistente de IA por MCP: pídele códigos QR editables, menús y páginas de enlaces, y consulta sus visitas. Gratis." },
  },
  connect: {
    en: { path: "/connect/", title: "Connect an assistant | Holi", description: "Choose whether an assistant may use your editable codes." },
    es: { path: "/es/conectar/", title: "Conectar un asistente | Holi", description: "Decide si un asistente puede usar tus códigos editables." },
  },
  privacy: {
    en: { path: "/privacy/", title: "Privacy | Holi", description: "What Holi does with your files, what stays in your browser and what the server can see." },
    es: { path: "/es/privacidad/", title: "Privacidad | Holi", description: "Qué hace Holi con tus archivos, qué se queda en tu navegador y qué puede ver el servidor." },
  },
  news: {
    en: { path: "/news/", title: "What’s new | Holi", description: "What changed in each version of Holi." },
    es: { path: "/es/novedades/", title: "Novedades | Holi", description: "Qué cambió en cada versión de Holi." },
  },
} as const satisfies Record<string, Record<"en" | "es", Words>>;

export type PageId = keyof typeof PAGES;
export const PAGE_IDS = (Object.keys(PAGES) as PageId[]).filter((page) => (LIVE || page !== "pages") && (AGENTS || page !== "agents") && page !== "connect");
const first = (lang: Lang) => lang === "en" || lang === "es";
/** Address, title and description, while building. Nothing if this language does not have the page. */
export const pageOf = (page: PageId, lang: Lang): Words | undefined => (lang === "en" || lang === "es" ? PAGES[page][lang] : PACKS?.[lang].pages[page]);
const find = (page: PageId, lang: Lang) => (first(lang) || PACKS ? pageOf(page, lang)?.path : carried?.paths[page]);
/** Some tools are only for one country, or wait until they work well in a language. */
export const has = (page: PageId, lang: Lang): boolean => find(page, lang) !== undefined;
export const pathOf = (page: PageId, lang: Lang): string => {
  const path = find(page, lang);
  if (path === undefined) throw new Error(`"${page}" does not exist in "${lang}": ask with has() before linking to it`);
  return path;
};
/** The same page in each language that has it. */
export const pathsIn = (page: PageId): Partial<Record<Lang, string>> => Object.fromEntries(LANGS.filter(({ id }) => has(page, id)).map(({ id }) => [id, pathOf(page, id)]));

export const DONATE = "https://ko-fi.com/holitools";
export const REPORT = "https://github.com/HugoAndresAmayaChairez/holi.tools/issues/new";

/** Page, name, what the workspace calls it and whether it waits in the menu of the bar. */
type Tab = [page: PageId, name: Text, mode?: string, more?: true];
const TABS: Tab[] = [
  ["qr", "Crear"],
  ["codes", "Mis códigos"],
  ["pages", "Páginas"],
  ["bulk", "Lote"],
  ["read", "Leer"],
];

export const IMAGE_TABS: Tab[] = [
  ["image", "Editar fotos"],
  ["idphoto", "Para documentos"],
];
export const LABEL_TABS: [page: PageId, name: Text][] = [
  ["badges", "Gafetes"],
  ["labels", "Etiquetas"],
];
export const SALE_TABS: [page: PageId, name: Text][] = [
  ["quote", "Cotización"],
  ["receipt", "Recibo"],
  ["salesNote", "Nota de venta"],
];
export const ZIP_TABS: [page: PageId, name: Text][] = [
  ["unzip", "Abrir"],
  ["zip", "Comprimir"],
];
export const QR_TABS = TABS.filter(([page]) => PAGE_IDS.includes(page));
/** Sections of one workspace: they switch without leaving the page, so open files stay. */
export const PDF_TABS: [page: PageId, name: Text, mode: "organize" | "photos" | "split" | "compress" | "sign" | "lock" | "bank" | "hide" | "jpg" | "number" | "water" | "read" | "word", more?: true][] = [
  ["pdf", "Organizar", "organize"],
  ["pdfSplit", "Dividir", "split"],
  ["pdfCompress", "Comprimir", "compress"],
  ["pdfSign", "Firmar", "sign"],
  ["pdfHide", "Tachar", "hide"],
  ["pdfWord", "PDF a Word", "word"],
  // The rest of the sections wait in a menu.
  ["pdfPhotos", "Fotos a PDF", "photos", true],
  ["pdfJpg", "PDF a JPG", "jpg", true],
  ["pdfRead", "Leer escaneos", "read", true],
  ["pdfNumber", "Numerar páginas", "number", true],
  ["pdfWater", "Marca de agua", "water", true],
  ["pdfLock", "Contraseña", "lock", true],
  ["pdfBank", "Banco a Excel", "bank", true],
];
