import type { Lang } from "./i18n";

/** One entry per public release; the first one matches package.json. */
export const NEWS: { version: string; date: string; items: Record<Lang, string[]> }[] = [
  {
    version: "1.3.0",
    date: "2026-12-31",
    items: {
      en: [
        "New, ZIP: open RAR, ZIP, 7z, ISO and other compressed files without installing anything. Look inside, preview, and take out one file, a few or everything.",
        "ZIP also opens files with a password or split in parts, turns a RAR or 7z into a ZIP, and passes what is inside to other Holi tools.",
        "Put files and folders in a ZIP or 7z, with a password if you want, or split in parts of the size you choose.",
      ],
      es: [
        "Nueva, ZIP: abre archivos RAR, ZIP, 7z, ISO y otros comprimidos sin instalar nada. Mira qué traen, ve una vista previa y saca un archivo, varios o todo.",
        "ZIP también abre los que tienen contraseña o vienen en partes, convierte un RAR o 7z a ZIP y pasa lo de adentro a otras herramientas de Holi.",
        "Junta archivos y carpetas en un ZIP o 7z, con contraseña si quieres, o divídelo en partes del tamaño que elijas.",
      ],
    },
  },
  {
    version: "1.2.0",
    date: "2026-12-31",
    items: {
      en: ["Metadata: choose or drop a whole folder, with everything inside it, and download it clean with the same folders."],
      es: ["Metadata: elige o suelta una carpeta entera, con todo lo que tiene dentro, y descárgala limpia con las mismas carpetas."],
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
