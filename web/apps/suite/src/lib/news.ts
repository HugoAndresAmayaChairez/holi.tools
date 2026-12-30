import type { Lang } from "./i18n";

/** One entry per public release; the first one matches package.json. */
export const NEWS: { version: string; date: string; items: Record<Lang, string[]> }[] = [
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
