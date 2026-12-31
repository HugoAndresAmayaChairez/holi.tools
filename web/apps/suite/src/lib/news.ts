import { PACKS, type Lang } from "./i18n";

/** One entry per public release; the first one matches package.json. The languages after the first two say it in `i18n/<language>/news.ts`. */
export const NEWS: { version: string; date: string; items: Record<"en" | "es", string[]> }[] = [
  {
    version: "1.3.0",
    date: "2026-12-31",
    items: {
      en: ["Holi now speaks Portuguese, French, German and Italian too, with its own guides in each language. Change it in the menu."],
      es: ["Holi ya habla también portugués, francés, alemán e italiano, con guías propias en cada idioma. Cámbialo en el menú."],
    },
  },
  {
    version: "1.2.0",
    date: "2026-12-31",
    items: {
      en: [
        "Resume, quotes, receipts and sales notes: write, pick a design and download a PDF with no watermark. Your documents stay in this browser.",
        "New, ZIP: open RAR, ZIP, 7z and ISO files without installing anything, even with a password or in parts. Look inside, take out what you need or turn them into a ZIP. You can also make a ZIP or 7z with a password or split in parts.",
        "Guides for everyday problems and direct pages for the most searched tasks. After a download, you can continue with that file in another tool.",
        "Tools are now in lists: open PDF, Image or Compress and see everything you can do there. A button takes you back to the list.",
        "Invoices: turn Mexican CFDI invoices into PDFs and an Excel file with totals, VAT by month and what is still owed.",
        "Metadata: choose or drop a whole folder, with everything inside it, and download it clean with the same folders.",
        "Transcribe: open several files at once, add more while one is being written and switch models without losing your text. More video and audio formats open.",
        "Read aloud: listen to a text, a PDF or a Word file with eight natural voices, in Latin American or Spain Spanish and in English, and save it as MP3.",
        "Badges and labels: turn an Excel list into badges, ID cards, price tags or address labels, with a QR code, a barcode or a photo on each one, and download the sheet ready to print.",
        "Lists: join Excel and CSV files, remove duplicates, fix names, phones, emails and dates, compare two lists, and turn a list into phone contacts.",
        "Compare: open two versions of a contract or text, in Word, PDF or scanned, and see every change. Save it as a PDF or as Word tracked changes.",
        "PDF: black out data for real, turn a PDF into Word or JPG, read scans, number pages and add a watermark. And a new page puts the photos and PDFs for an application in one file, under the size limit.",
      ],
      es: [
        "Currículum, cotizaciones, recibos y notas de venta: escribe, elige un diseño y descarga tu PDF sin marca de agua. Tus documentos se quedan en este navegador.",
        "Nueva, ZIP: abre archivos RAR, ZIP, 7z e ISO sin instalar nada, aunque tengan contraseña o vengan en partes. Mira qué traen, saca lo que necesites o conviértelos a ZIP. También crea un ZIP o 7z con contraseña o dividido en partes.",
        "Guías para resolver lo de todos los días y páginas directas para las tareas más buscadas. Al descargar, puedes seguir con ese archivo en otra herramienta.",
        "Las herramientas ahora están en listas: abre PDF, Imagen o Comprimir y mira todo lo que puedes hacer ahí. Un botón te regresa a la lista.",
        "Facturas: pasa los XML del SAT a PDF y a un Excel con totales, IVA por mes y lo que falta por cobrar y pagar.",
        "Metadatos: elige o suelta una carpeta entera, con todo lo que tiene dentro, y descárgala limpia con las mismas carpetas.",
        "Transcribir: abre varios archivos a la vez, agrega más mientras otro se escribe y cambia de modelo sin perder el texto. También abre más formatos de audio y video.",
        "Leer en voz alta: escucha un texto, un PDF o un Word con ocho voces naturales, en español latino, de España o en inglés, y descárgalo en MP3.",
        "Gafetes y etiquetas: pasa una lista de Excel a gafetes, credenciales, etiquetas de precio o de dirección, con un QR, un código de barras o una foto en cada una, y descarga la hoja lista para imprimir.",
        "Listas: une archivos de Excel y CSV, quita repetidos, arregla nombres, teléfonos, correos y fechas, compara dos listas y pasa una lista a los contactos de tu celular.",
        "Comparar: abre dos versiones de un contrato o un texto, en Word, PDF o escaneado, y mira cada cambio. Guárdalo en PDF o en Word con control de cambios.",
        "PDF: tacha datos de verdad, pasa un PDF a Word o JPG, lee escaneos, numera páginas y pon marca de agua. Y una página nueva junta las fotos y PDF de un trámite en un solo archivo, con el peso que piden.",
      ],
    },
  },
  {
    version: "1.1.1",
    date: "2026-12-31",
    items: {
      en: ["QR: connect Holi to Claude, ChatGPT or another assistant, and ask it to create or change your editable codes and pages."],
      es: ["QR: conecta Holi con Claude, ChatGPT u otro asistente y pídele crear o cambiar tus códigos editables y tus páginas."],
    },
  },
  {
    version: "1.1.0",
    date: "2026-12-31",
    items: {
      en: [
        "Home: type what you need to do, or drop a file, and Holi takes you to the right tool with your file already open.",
        "PDF: merge, split, reorder, compress, sign and lock PDFs, turn photos into a PDF, and turn Mexican bank statements into Excel.",
        "Scan: photograph paper, straighten it, remove shadows and save it as a PDF, or copy its text.",
        "Video: compress for WhatsApp or email, trim, make a GIF, save the sound as MP3, or split a song into vocals and music.",
        "Transcribe: turn speech in audio and video into text and subtitles, without sending it anywhere.",
        "Chat: turn an exported WhatsApp chat into a PDF, with its photos and emoji.",
        "Record: your screen, camera and voice, with cuts and silence removal at the end.",
        "Drop: rooms to chat and pass files straight from one device to another, share your screen and write notes together.",
        "QR: editable codes, which you can point somewhere else after printing them, and pages with your links, your menu or your contact details.",
        "Image: remove the background, cover faces and data, add a watermark, sizes for social networks, and passport, visa and ID photos ready to print.",
      ],
      es: [
        "Portada: escribe lo que necesitas hacer, o suelta un archivo, y Holi te lleva a la herramienta correcta con tu archivo ya abierto.",
        "PDF: une, divide, ordena, comprime, firma y protege tus PDF, convierte fotos en PDF y pasa estados de cuenta a Excel.",
        "Scan: toma foto a tus hojas, enderézalas, quítales las sombras y guárdalas en PDF, o saca su texto.",
        "Video: comprime para WhatsApp o correo, recorta, crea un GIF, guarda el sonido en MP3 o separa la voz y la música de una canción.",
        "Transcribir: pasa a texto la voz de tus audios y videos, y crea subtítulos, sin enviarlos a ningún lado.",
        "Chat: pasa un chat exportado de WhatsApp a PDF, con sus fotos y emojis.",
        "Grabar: tu pantalla, tu cámara y tu voz, con cortes y sin silencios al terminar.",
        "Drop: salas para chatear y pasar archivos directo de un equipo a otro, compartir pantalla y escribir notas juntos.",
        "QR: códigos editables, que puedes cambiar de destino después de imprimirlos, y páginas con tus enlaces, tu menú o tus datos de contacto.",
        "Image: quita el fondo, tapa caras y datos, pon marca de agua, usa medidas para redes y haz fotos de pasaporte, visa e infantiles listas para imprimir.",
      ],
    },
  },
  {
    version: "1.0.0",
    date: "2026-12-30",
    items: {
      en: [
        "Holi is new from the ground up: one site, one home page and a menu that takes you from one tool to another.",
        "QR: 17 kinds of content, 16 shapes, logo, gradients and frames. Every code is read back to check it before you export it as PNG, SVG, PDF, JPG or WebP.",
        "QR: save your codes in folders, make up to 1,000 at once with label sheets, and read codes from an image or your camera.",
        "Image: compress, crop, turn and convert many photos at once, with a before and after view. It opens iPhone HEIC photos.",
        "Metadata: see what photos, videos, PDF, Office and MP3 files reveal, and download clean copies without losing quality.",
      ],
      es: [
        "Holi es nuevo desde cero: un solo sitio, una portada y un menú que te lleva de una herramienta a otra.",
        "QR: 17 tipos de contenido, 16 formas, logo, degradados y marcos. Cada código se vuelve a leer para revisarlo antes de exportarlo en PNG, SVG, PDF, JPG o WebP.",
        "QR: guarda tus códigos en carpetas, crea hasta 1,000 a la vez con hojas de etiquetas y lee códigos desde una imagen o tu cámara.",
        "Image: comprime, recorta, gira y convierte muchas fotos a la vez, con vista de antes y después. Abre las fotos HEIC del iPhone.",
        "Metadata: mira qué revelan tus fotos, videos, PDF, archivos de Office y MP3, y descarga copias limpias sin perder calidad.",
      ],
    },
  },
];

/** What a language tells: a new one starts with the release that brought it. */
export const newsIn = (lang: Lang) =>
  NEWS.flatMap(({ version, date, items }) => {
    const told = lang === "en" || lang === "es" ? items[lang] : PACKS?.[lang].news[version];
    return told ? [{ version, date, items: told }] : [];
  });
