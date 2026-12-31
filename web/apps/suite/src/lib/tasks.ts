import { carried, LANG, type Lang, type Text } from "./i18n";
import type { FamilyId } from "./families";
import { isArchive } from "./zip/plan";
import { has, LIVE, pathOf, type PageId } from "./site";
import { nameOf, plain, TOOLS, type Tool } from "./tools";

/** What a file is, to offer only what can be done with it. */
export type FileKind = "image" | "video" | "audio" | "pdf" | "chat" | "sheet" | "text" | "archive" | "invoice" | "other";

/**
 * One thing a person comes to do. Tools stay few and tasks can be many: a new
 * task is a line here, and search, home, menu and the full list pick it up.
 */
export interface Task {
  id: string;
  tool: string;
  /** Lists it appears in, as many as someone would look in. The first is where "back" goes for those who arrive from outside. */
  families: FamilyId[];
  name: Text;
  /** Other words people use for it, in Spanish and English, without accents. The other languages say theirs in `i18n/<language>/search.ts`. */
  words: string;
  page: PageId;
  /** What the page should have ready, sent after the # of the address. */
  start?: string;
  /** Files the task can begin with. */
  files?: FileKind[];
  /** Offered on the home page before anyone types. */
  top?: true;
}

const ANY: FileKind[] = ["image", "video", "audio", "pdf", "chat", "sheet", "text", "archive", "invoice", "other"];

const ALL: Task[] = [
  { id: "pdf-merge", tool: "pdf", families: ["pdf", "documents"], name: "Unir varios PDF en uno", words: "juntar combinar pegar documentos merge join combine", page: "pdf", files: ["pdf"], top: true },
  { id: "pdf-compress", tool: "pdf", families: ["pdf", "compress"], name: "Comprimir un PDF", words: "bajar reducir peso tamano mb ligero tramite sat correo reduce size smaller shrink compress", page: "pdfCompress", files: ["pdf"] },
  { id: "pdf-sign", tool: "pdf", families: ["pdf", "documents"], name: "Firmar un PDF", words: "firma contrato documento rubrica fecha llenar signature sign contract fill", page: "pdfSign", files: ["pdf"], top: true },
  { id: "pdf-photos", tool: "pdf", families: ["pdf", "convert", "image"], name: "Convertir fotos a PDF", words: "imagen imagenes jpg png heic pasar documento image picture photo convert", page: "pdfPhotos", files: ["image"] },
  { id: "pdf-pack", tool: "pdf", families: ["pdf", "documents", "compress"], name: "Armar un expediente para un trámite", words: "papeles documentos juntar tramites requisitos solicitud inscripcion beca visa credito fotos ine curp acta comprobante domicilio peso maximo limite paperwork documents bundle packet form size limit apply", page: "pdfPack", files: ["pdf", "image"] },
  { id: "pdf-order", tool: "pdf", families: ["pdf"], name: "Ordenar, girar o quitar páginas de un PDF", words: "eliminar borrar rotar mover hojas reorder rotate delete remove pages", page: "pdf", files: ["pdf"] },
  { id: "pdf-split", tool: "pdf", families: ["pdf"], name: "Dividir un PDF o sacar páginas", words: "separar cortar extraer hojas split extract separate pages", page: "pdfSplit", files: ["pdf"] },
  { id: "pdf-word", tool: "pdf", families: ["pdf", "convert", "documents"], name: "Pasar un PDF a Word", words: "docx doc editar editable modificar texto convertir convert edit", page: "pdfWord", files: ["pdf"] },
  { id: "pdf-jpg", tool: "pdf", families: ["pdf", "convert", "image"], name: "Pasar un PDF a JPG o PNG", words: "imagen imagenes foto fotos paginas convertir picture image pages convert", page: "pdfJpg", files: ["pdf"] },
  { id: "pdf-hide", tool: "pdf", families: ["pdf", "protect", "documents"], name: "Tachar datos de un PDF", words: "censurar tapar ocultar borrar testar anonimizar curp rfc privado redact black out hide censor", page: "pdfHide", files: ["pdf"] },
  { id: "pdf-number", tool: "pdf", families: ["pdf", "documents"], name: "Numerar las páginas de un PDF", words: "foliar folio numero numeros page numbers number bates", page: "pdfNumber", files: ["pdf"] },
  { id: "pdf-water", tool: "pdf", families: ["pdf", "protect"], name: "Poner marca de agua a un PDF", words: "sello copia borrador confidencial logo ine identificacion watermark stamp draft", page: "pdfWater", files: ["pdf"] },
  { id: "pdf-lock", tool: "pdf", families: ["pdf", "protect"], name: "Poner contraseña a un PDF", words: "proteger clave cifrar bloquear password protect lock encrypt", page: "pdfLock", files: ["pdf"] },
  { id: "pdf-unlock", tool: "pdf", families: ["pdf"], name: "Quitar la contraseña de un PDF", words: "desbloquear desproteger clave abrir unlock remove password", page: "pdfLock", files: ["pdf"] },
  { id: "pdf-bank", tool: "pdf", families: ["excel", "pdf", "convert", "documents"], name: "Pasar un estado de cuenta a Excel", words: "banco bbva banorte santander banamex hsbc csv movimientos gastos hoja calculo contabilidad convertir pdf bank statement spreadsheet convert", page: "pdfBank", files: ["pdf"] },

  { id: "image-back", tool: "image", families: ["image"], name: "Quitar el fondo de una foto", words: "borrar eliminar transparente recortar silueta producto imagen png background remove transparent cutout", page: "image", start: "back", files: ["image"], top: true },
  { id: "image-light", tool: "image", families: ["image", "compress"], name: "Comprimir fotos", words: "bajar reducir peso tamano ligero imagen imagenes kb mb reduce size smaller compress image", page: "image", start: "light", files: ["image"] },
  { id: "image-form", tool: "image", families: ["image", "compress", "documents"], name: "Foto de menos de 500 KB para un trámite", words: "peso maximo limite formulario correo subir imagen kb size limit form upload", page: "image", start: "mail", files: ["image"] },
  { id: "image-jpg", tool: "image", families: ["image", "convert"], name: "Convertir fotos HEIC de iPhone a JPG", words: "heif imagen formato apple convert format", page: "image", start: "jpg", files: ["image"] },
  { id: "image-convert", tool: "image", families: ["image", "convert"], name: "Convertir fotos a PNG, WebP o AVIF", words: "imagen formato pasar cambiar jpg convert format", page: "image", start: "png", files: ["image"] },
  { id: "image-id", tool: "image", families: ["image", "documents"], name: "Foto infantil, para pasaporte o visa", words: "credencial diploma ovalo tamano imprimir documentos carnet id passport photo print official", page: "idphoto", files: ["image"], top: true },
  { id: "image-crop", tool: "image", families: ["image"], name: "Recortar una foto", words: "cortar encuadrar imagen crop cut trim resize", page: "image", start: "crop", files: ["image"] },
  { id: "image-social", tool: "image", families: ["image"], name: "Foto a la medida de Instagram, Facebook o YouTube", words: "redes sociales historia story portada miniatura perfil post tiktok linkedin tamano cover thumbnail profile size", page: "image", start: "crop", files: ["image"] },
  { id: "image-cover", tool: "image", families: ["image", "protect"], name: "Tapar caras o datos en una foto", words: "censurar difuminar pixelear ocultar borrar rostro placa ine tarjeta blur censor hide face redact pixelate", page: "image", start: "cover", files: ["image"] },
  { id: "image-mark", tool: "image", families: ["image", "protect"], name: "Poner marca de agua a tus fotos", words: "logo firma texto proteger copia ine identificacion watermark protect", page: "image", start: "mark", files: ["image"] },

  { id: "video-whatsapp", tool: "video", families: ["video", "compress"], name: "Comprimir un video para WhatsApp", words: "enviar mandar pesado bajar reducir peso 16 mb send compress reduce size smaller", page: "video", start: "whatsapp", files: ["video"], top: true },
  { id: "video-light", tool: "video", families: ["video", "compress", "convert"], name: "Convertir un video a MP4 más ligero", words: "mov webm mkv comprimir reducir peso formato iphone convert compress format size", page: "video", start: "light", files: ["video"] },
  { id: "video-mail", tool: "video", families: ["video", "compress"], name: "Comprimir un video para enviarlo por correo", words: "email gmail adjuntar 25 mb reducir peso mail attach send compress", page: "video", start: "mail", files: ["video"] },
  { id: "video-cut", tool: "video", families: ["video"], name: "Recortar un video", words: "cortar partes tramo editar trim cut clip shorten", page: "video", start: "cut", files: ["video"] },
  { id: "video-sound", tool: "video", families: ["video", "audio", "convert"], name: "Sacar el audio de un video en MP3", words: "extraer musica sonido convertir mp4 extract music sound convert", page: "video", start: "sound", files: ["video"] },
  { id: "audio-stems", tool: "video", families: ["audio"], name: "Separar la voz y la música de una canción", words: "karaoke instrumental pista quitar voz vocal acapella cancion sin letra stems split vocals remove voice music song", page: "video", start: "stems", files: ["audio", "video"] },
  { id: "video-gif", tool: "video", families: ["video", "convert"], name: "Convertir un video en GIF", words: "animacion animado meme animation animated convert", page: "video", start: "gif", files: ["video"] },
  { id: "audio-cut", tool: "video", families: ["audio"], name: "Recortar un audio o una canción", words: "cortar musica tono ringtone nota voz mp3 trim cut music song", page: "video", start: "cut", files: ["audio"] },
  { id: "audio-mp3", tool: "video", families: ["audio", "convert"], name: "Convertir un audio a MP3", words: "musica nota voz whatsapp opus ogg m4a wav flac pasar formato convert music voice note", page: "video", start: "sound", files: ["audio"] },

  { id: "cfdi-excel", tool: "invoices", families: ["excel", "documents", "convert"], name: "Pasar facturas XML a Excel con totales", words: "cfdi sat factura contabilidad contador iva isr declaracion emitidas recibidas complemento pago nomina retenciones reporte ingresos gastos deducciones mexican invoice spreadsheet accounting tax", page: "invoices", files: ["invoice"] },
  { id: "cfdi-pdf", tool: "invoices", families: ["excel", "documents", "convert"], name: "Pasar facturas XML a PDF", words: "cfdi sat factura representacion impresa imprimir masivo lote zip convertir recibo nomina abrir visor leer mexican invoice convert print view", page: "invoices", files: ["invoice"] },

  { id: "scan-pdf", tool: "scan", families: ["documents", "pdf", "convert"], name: "Escanear hojas con el celular", words: "digitalizar documento papel recibo factura foto pdf sombras scanner camscanner document paper receipt phone", page: "scan", files: ["image"], top: true },
  { id: "scan-text", tool: "scan", families: ["documents", "image", "convert"], name: "Sacar el texto de una foto", words: "ocr copiar letras leer imagen transcribir extract copy text image read", page: "scan", files: ["image"] },
  { id: "pdf-read", tool: "pdf", families: ["pdf", "documents", "convert"], name: "Leer un PDF escaneado", words: "ocr texto buscar copiar sacar extraer escaneo scan text searchable read extract", page: "pdfRead", files: ["pdf"] },

  { id: "resume-make", tool: "resume", families: ["documents"], name: "Hacer un currículum en PDF", words: "cv curriculo hoja de vida vitae plantilla trabajo empleo crear resume template job create builder", page: "resume" },
  { id: "sale-quote", tool: "sale", families: ["documents"], name: "Hacer una cotización", words: "cotizar presupuesto precio cliente negocio propuesta formato pdf iva quote quotation estimate budget make", page: "quote" },
  { id: "sale-receipt", tool: "sale", families: ["documents"], name: "Hacer un recibo de pago", words: "renta arrendamiento anticipo dinero comprobante recibi formato pdf receipt payment rent deposit make", page: "receipt" },
  { id: "sale-note", tool: "sale", families: ["documents"], name: "Hacer una nota de venta", words: "remision ticket cliente negocio formato pdf vender invoice sales note bill make", page: "salesNote" },

  { id: "chat-pdf", tool: "chat", families: ["documents", "pdf", "convert"], name: "Pasar un chat de WhatsApp a PDF", words: "conversacion mensajes exportar guardar imprimir respaldo zip fotos burbujas convertir conversation messages export save print backup convert", page: "chat", files: ["chat"] },

  { id: "record-screen", tool: "record", families: ["video"], name: "Grabar la pantalla", words: "captura video tutorial computadora screen recorder capture desktop", page: "record", start: "screen", top: true },
  { id: "record-both", tool: "record", families: ["video"], name: "Grabar la pantalla con tu cámara", words: "video clase presentacion tutorial loom webcam screen camera lesson presentation", page: "record", start: "both" },
  { id: "record-voice", tool: "record", families: ["audio"], name: "Grabar tu voz", words: "audio microfono nota podcast grabadora sonido voice recorder mic sound note", page: "record", start: "voice" },
  { id: "record-camera", tool: "record", families: ["video"], name: "Grabarte con la cámara", words: "video webcam selfie camera record yourself", page: "record", start: "camera" },

  { id: "list-clean", tool: "lists", families: ["excel"], name: "Limpiar una lista de Excel", words: "arreglar corregir ordenar nombres mayusculas telefonos correos fechas espacios csv base datos formato clean fix names phones spreadsheet data", page: "listClean", files: ["sheet"] },
  { id: "list-dupes", tool: "lists", families: ["excel"], name: "Quitar repetidos de una lista de Excel", words: "duplicados eliminar borrar dobles clientes contactos depurar csv duplicates remove dedupe repeated", page: "listClean", files: ["sheet"] },
  { id: "list-merge", tool: "lists", families: ["excel"], name: "Unir varias listas de Excel en una", words: "juntar combinar consolidar archivos hojas libros csv merge join combine files sheets", page: "listMerge", files: ["sheet"] },
  { id: "list-compare", tool: "lists", families: ["excel"], name: "Comparar o cruzar dos listas de Excel", words: "buscarv buscarx vlookup xlookup diferencias faltan coinciden csv compare match differences missing", page: "listCompare", files: ["sheet"] },
  { id: "list-contacts", tool: "lists", families: ["excel", "convert"], name: "Pasar una lista de Excel a los contactos del celular", words: "vcf vcard importar agregar agenda telefonos android iphone google whatsapp csv import phone contacts", page: "listContacts", files: ["sheet"] },

  { id: "qr-link", tool: "qr", families: [], name: "Crear un código QR para un enlace", words: "generador pagina web sitio link url logo menu generator make website", page: "qr", start: "url", top: true },
  { id: "qr-wifi", tool: "qr", families: [], name: "Código QR de tu wifi", words: "red internet contrasena compartir network password share guests", page: "qr", start: "wifi" },
  { id: "qr-contact", tool: "qr", families: [], name: "Código QR con tus datos de contacto", words: "tarjeta presentacion vcard telefono agenda business card phone", page: "qr", start: "vcard" },
  { id: "qr-whatsapp", tool: "qr", families: [], name: "Código QR que abre tu WhatsApp", words: "chat mensaje negocio message business", page: "qr", start: "whatsapp" },
  { id: "qr-page", tool: "qr", families: [], name: "Página con tus enlaces o tu menú", words: "linktree restaurante carta bio instagram qr editable links page restaurant", page: "pages" },
  { id: "qr-bulk", tool: "qr", families: ["excel"], name: "Muchos códigos QR y hojas de etiquetas", words: "lote masivo csv excel inventario imprimir bulk many labels print inventory", page: "bulk" },
  { id: "qr-read", tool: "qr", families: [], name: "Leer un código QR desde una imagen", words: "escanear abrir captura decodificar scan decode screenshot", page: "read", files: ["image"] },

  { id: "badges-list", tool: "labels", families: ["documents", "excel"], name: "Hacer gafetes desde una lista", words: "gafete evento congreso acreditacion identificacion nombre personalizados lote csv imprimir qr name badge badges event conference tag print bulk", page: "badges", files: ["sheet"] },
  { id: "badges-card", tool: "labels", families: ["documents", "excel", "image"], name: "Hacer credenciales con foto", words: "credencial escolar alumno empleado escuela identificacion carnet lote imprimir school employee student id card photo print", page: "badges", start: "card" },
  { id: "labels-price", tool: "labels", families: ["documents", "excel"], name: "Hacer etiquetas de precio con código de barras", words: "etiqueta producto productos tienda inventario barras code128 sku imprimir price tag product store barcode label labels", page: "labels", start: "price", files: ["sheet"] },
  { id: "labels-address", tool: "labels", families: ["documents", "excel"], name: "Hacer etiquetas de dirección para envíos", words: "etiqueta correo sobre paquete destinatario domicilio avery 5160 imprimir address mailing shipping label labels envelope", page: "labels", start: "address", files: ["sheet"] },
  { id: "labels-qr", tool: "labels", families: ["documents", "excel"], name: "Hacer etiquetas con un QR distinto en cada una", words: "etiqueta codigo inventario activo fijo equipo lote imprimir asset inventory label labels", page: "labels", start: "qr", files: ["sheet"] },
  { id: "labels-roll", tool: "labels", families: ["documents"], name: "Etiquetas para impresora térmica", words: "etiqueta rollo zebra dymo termica 50x25 4x6 thermal printer roll label labels", page: "labels", start: "roll", files: ["sheet"] },
  { id: "labels-place", tool: "labels", families: ["documents"], name: "Tarjetas con nombre para las mesas", words: "boda invitados lugar personificador mesa evento fiesta wedding place cards guests table seating", page: "labels", start: "place", files: ["sheet"] },

  { id: "voice-text", tool: "voice", families: ["audio", "convert"], name: "Pasar un audio a texto", words: "transcribir transcripcion nota voz whatsapp entrevista clase junta reunion grabacion escribir dictado transcribe transcript speech interview meeting lecture voice note", page: "voice", start: "text", files: ["audio", "video"], top: true },
  { id: "voice-video", tool: "voice", families: ["video"], name: "Poner subtítulos a un video", words: "subtitular subtitulado pegar quemar letras captions subtitle reels tiktok capcut automaticos add burn", page: "voice", start: "video", files: ["video"] },
  { id: "voice-srt", tool: "voice", families: ["video", "audio"], name: "Crear un archivo SRT o VTT de subtítulos", words: "youtube subtitular captions subtitles file generar", page: "voice", start: "srt", files: ["video", "audio"] },

  { id: "speak-text", tool: "speak", families: ["audio", "documents"], name: "Leer un texto en voz alta", words: "texto a voz convertir audio mp3 escuchar narrar narrador locutor voces tts lector pronunciar text to speech read aloud listen narrator voice over natural reader", page: "speak" },
  { id: "speak-pdf", tool: "speak", families: ["audio", "pdf", "documents", "convert"], name: "Pasar un PDF a audio", words: "leer escuchar oir pdf mp3 audiolibro libro apuntes estudiar word docx voz alta texto listen read aloud audiobook book notes study speech convert", page: "speak", start: "file", files: ["pdf"] },

  { id: "zip-open", tool: "zip", families: ["compress"], name: "Abrir un archivo RAR, ZIP o 7z", words: "descomprimir extraer sacar unzip unrar winrar 7zip iso tar gz cab abrir comprimido extract open decompress uncompress archive", page: "unzip", files: ["archive"] },
  { id: "zip-convert", tool: "zip", families: ["compress", "convert"], name: "Convertir RAR o 7z a ZIP", words: "pasar cambiar formato comprimido convert change format archive", page: "unzip", files: ["archive"] },
  { id: "zip-make", tool: "zip", families: ["compress"], name: "Comprimir archivos o carpetas en un ZIP", words: "juntar crear carpeta 7z rar comprimir comprimido documentos varios zip compress folder files create make archive", page: "zip", files: ANY },
  { id: "zip-lock", tool: "zip", families: ["compress", "protect"], name: "Poner contraseña a archivos o a una carpeta", words: "proteger clave cifrar bloquear zip 7z password protect lock encrypt folder files aes", page: "zip", start: "lock", files: ANY },
  { id: "zip-split", tool: "zip", families: ["compress"], name: "Dividir un archivo grande en partes", words: "partir pedazos volumenes enviar correo limite pesado zip split parts volumes large big send mail", page: "zip", start: "split", files: ANY },

  { id: "drop-files", tool: "drop", families: [], name: "Pasar archivos del celular a la computadora", words: "enviar mandar transferir compartir telefono compu laptop airdrop fotos videos wetransfer send share transfer phone computer files", page: "drop", files: ANY, top: true },
  { id: "drop-screen", tool: "drop", families: [], name: "Mostrar tu pantalla a alguien", words: "compartir ver remoto share screen show", page: "drop" },
  { id: "drop-chat", tool: "drop", families: [], name: "Abrir una sala para chatear", words: "mensajes temporal privado texto grupo chat room private messages notes notas", page: "drop" },

  { id: "compare-files", tool: "compare", families: ["documents", "pdf"], name: "Comparar dos versiones de un documento", words: "diferencias cambios contrato word docx pdf texto version cotejar revisar que cambio control compare differences changes contract versions diff redline", page: "compare", files: ["pdf", "text"] },

  { id: "meta-see", tool: "metadata", families: ["protect", "documents"], name: "Ver qué datos esconde un archivo", words: "metadatos exif informacion autor fecha camara carpeta folder hidden data info author date metadata", page: "metadata", files: ANY },
  { id: "meta-place", tool: "metadata", families: ["protect", "image"], name: "Quitar la ubicación de una foto", words: "gps lugar metadatos exif borrar limpiar privacidad carpeta folder location remove clean privacy", page: "metadata", files: ["image", "video"] },
];
export const TASKS = ALL.filter((task) => LIVE || task.page !== "pages");
/** The ones that exist in a language: those whose page does. */
export const tasksOf = (lang: Lang): Task[] => TASKS.filter((task) => has(task.page, lang));

export const linkOf = (task: Task, lang: Lang): string => pathOf(task.page, lang) + (task.start ? `#${task.start}` : "");
export const toolOf = (task: Task): Tool => TOOLS.find((tool) => tool.id === task.tool)!;

export function fileKind({ name, type }: { name: string; type: string }): FileKind {
  if (/whatsapp.*\.(zip|txt)$|^_chat\.txt$/i.test(name)) return "chat";
  if (/\.(xlsx|xlsm|xls|ods|csv|tsv)$/i.test(name) || type === "text/csv") return "sheet";
  // The SAT names its downloads with an identifier.
  if (/\.xml$|^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}(_\d+)?\.zip$/i.test(name)) return "invoice";
  if (type === "application/pdf" || /\.pdf$/i.test(name)) return "pdf";
  if (type.startsWith("image/") || /\.(heic|heif|avif)$/i.test(name)) return "image";
  if (type.startsWith("audio/") || /\.(mp3|m4a|opus|ogg|flac|wav)$/i.test(name)) return "audio";
  if (type.startsWith("video/") || /\.(mkv|mov|mp4|webm)$/i.test(name)) return "video";
  if (isArchive(name)) return "archive";
  if (/\.(docx|odt|txt|md)$/i.test(name)) return "text";
  return "other";
}
/** What can be done with all of these files at once. */
export function tasksFor(kinds: FileKind[]): Task[] {
  const fits = tasksOf(LANG).filter((task) => kinds.length > 0 && kinds.every((kind) => task.files?.includes(kind)));
  // The most common ones first; the ones that take anything, last.
  const rank = (task: Task) => (task.files === ANY ? 2 : task.top ? 0 : 1);
  return fits.sort((a, b) => rank(a) - rank(b));
}

/** What usually comes after downloading each kind of file, in order. */
const AFTER: Partial<Record<FileKind, string[]>> = {
  image: ["pdf-photos", "image-back", "image-light", "image-cover"],
  pdf: ["pdf-sign", "pdf-compress", "pdf-merge", "pdf-lock"],
  video: ["video-whatsapp", "voice-video", "video-gif", "video-cut"],
  audio: ["voice-text", "audio-cut", "audio-stems"],
};
/** Next steps in other tools for files that just left `tool`. Codes are finished when they are downloaded, and ZIP offers its own steps without closing the archive. */
export function tasksAfter(kinds: FileKind[], tool: string): Task[] {
  if (tool === "qr" || tool === "zip" || !kinds.length || kinds.some((kind) => kind !== kinds[0])) return [];
  const ids = AFTER[kinds[0]];
  if (!ids) return [];
  return [...ids, "drop-files"].flatMap((id) => tasksOf(LANG).find((task) => task.id === id) ?? []).filter((task) => task.tool !== tool).slice(0, 4);
}

/** Words that say nothing about what someone needs. */
const EMPTY = new Set("a al hacer hago make making con como de del el en la las lo los mi mis o para por que quiero necesito puedo se su sus tu tus un una unos unas y the an and for from how i in into my of on or to want need with ".concat(carried?.empty ?? "").split(" "));
const split = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const wordsOf = (text: string) => split(text).filter((word) => !EMPTY.has(word));

/** One letter wrong, missing, extra or swapped with the next one. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  const rest = (text: string, from: number) => text.slice(at + from);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1)
    || (a[at] === b[at + 1] && a[at + 1] === b[at] && rest(a, 2) === rest(b, 2));
}
/** From 0, not alike, to 1, the same word. */
function alike(asked: string, word: string): number {
  if (asked === word) return 1;
  if (word.startsWith(asked)) return 0.8;
  if (word.length >= 4 && asked.startsWith(word) && asked.length - word.length <= 2) return 0.8;
  return asked.length >= 5 && near(asked, word) ? 0.4 : 0;
}

/** Tasks for what someone typed, best first. `say` gives each name in the language of the page. */
export function search(query: string, say: (text: Text) => string): Task[] {
  const all = split(query);
  const asked = all.filter((word, at) => !EMPTY.has(word) || (all.length === 1 && at === 0));
  if (!asked.length) return [];
  const scored = tasksOf(LANG).map((task) => {
    const tool = toolOf(task);
    const fields: [string[], number][] = [[wordsOf(say(task.name)), 3], [wordsOf(`${tool.name} ${tool.es ?? ""} ${nameOf(tool, LANG)}`), 2.5], [wordsOf(`${task.words} ${carried?.search[task.id] ?? ""}`), 2]];
    let found = 0;
    let score = 0;
    for (const word of asked) {
      const best = Math.max(...fields.map(([words, weight]) => weight * Math.max(0, ...words.map((other) => alike(word, other)))));
      if (best) found++;
      score += best;
    }
    return { task, found, score };
  });
  // Whole sentences are welcome: a stray word does not empty the list.
  const most = Math.max(...scored.map((item) => item.found));
  if (most < asked.length / 2) return [];
  return scored.filter((item) => item.found === most).sort((a, b) => b.score - a.score).map((item) => item.task);
}
