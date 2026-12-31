import { PACKS, type Lang } from "./i18n";
import { LANGS } from "./i18n/langs";
import { linkOf, tasksOf, type Task } from "./tasks";

export interface Copy {
  path: string;
  /** Title of the search result, without the brand. */
  title: string;
  description: string;
  heading: string;
  lead: string;
  steps: string[];
  /** What people ask before they trust the result: a question and its answer. */
  more: [question: string, answer: string][];
}
/**
 * A page of its own for a task people search for by name. It takes the file and
 * opens the tool with everything ready, so the tool stays in one place.
 */
export interface Landing extends Record<"en" | "es", Copy> {
  /** Id of the task in `tasks.ts`. */
  task: string;
  /** Tasks to offer next. */
  also: string[];
}

export const LANDINGS: Landing[] = [
  {
    task: "image-back",
    also: ["image-id", "image-mark", "image-form"],
    es: {
      path: "/es/imagen/quitar-fondo/",
      title: "Quitar el fondo de una foto gratis",
      description: "Quita el fondo de tus fotos y descárgalas en PNG transparente o con fondo de color. Tamaño completo, sin registro y sin marca de agua.",
      heading: "Quitar el fondo de una foto",
      lead: "Elige una foto y descárgala con fondo transparente, blanco o del color que quieras, a su tamaño completo.",
      steps: [
        "Elige tu foto. Se abre en Imagen con la opción Fondo lista.",
        "Espera unos segundos: el fondo se quita solo. Si no acierta, dile si quieres conservar una persona o un objeto.",
        "Corrige a mano lo que falte con Recuperar y Borrar, elige el fondo nuevo y descarga.",
      ],
      more: [
        ["¿Baja la calidad de mi foto?", "No la hacemos más chica: sale con las mismas medidas que la original. Muchos sitios te dan gratis una versión pequeña y cobran la grande."],
        ["¿Qué fotos salen mejor?", "Las que tienen buena luz y un fondo distinto a la persona o al producto. El cabello suelto, el vidrio y las telas transparentes son lo más difícil; para eso está el pincel."],
        ["¿Se suben mis fotos?", "No. El programa que recorta se descarga a tu navegador y trabaja ahí. La primera vez son unos 7 MB para personas y 46 MB para objetos; después ya no se vuelve a descargar."],
      ],
    },
    en: {
      path: "/image/remove-background/",
      title: "Remove the background of a photo, free",
      description: "Remove the background of your photos and save a transparent PNG or a new color. Full size, no sign-up and no watermark.",
      heading: "Remove the background of a photo",
      lead: "Choose a photo and download it with a transparent, white or colored background, at its full size.",
      steps: [
        "Choose your photo. It opens in Image with Background ready.",
        "Wait a few seconds: the background goes away on its own. If it misses, say whether you want to keep a person or an object.",
        "Fix what is left by hand with Restore and Erase, pick the new background and download.",
      ],
      more: [
        ["Will my photo lose quality?", "We do not make it smaller: it leaves with the same dimensions as the original. Many sites give you a small version for free and charge for the large one."],
        ["Which photos work best?", "Photos with good light and a background that differs from the person or product. Loose hair, glass and sheer fabric are the hardest; the brush is there for those."],
        ["Are my photos uploaded?", "No. The program that cuts them out is downloaded to your browser and works there. The first time it is about 7 MB for people and 46 MB for objects; after that it is not downloaded again."],
      ],
    },
  },
  {
    task: "image-form",
    also: ["image-jpg", "pdf-photos", "pdf-compress"],
    es: {
      path: "/es/imagen/comprimir/",
      title: "Bajar el peso de una foto a 500 KB o menos",
      description: "Baja el peso de una foto a 500, 200 o 100 KB para subirla a un trámite o formulario. Escribe el máximo que te piden. Gratis y sin subirla.",
      heading: "Bajar el peso de una foto",
      lead: "Para cuando un trámite o formulario te dice que tu foto pesa demasiado. Empieza en 500 KB y puedes pedir menos.",
      steps: [
        "Elige una o varias fotos. Se abren con el límite de 500 KB ya puesto.",
        "Si te piden otro peso, escríbelo en «Cada foto pesará menos de (KB)».",
        "Compara el antes y el después, y descarga el JPG.",
      ],
      more: [
        ["¿Cuánto puedo bajarla?", "Depende de la foto, pero una de celular suele quedar bien en 200 KB. Si el límite es muy bajo, también se reducen sus medidas. Si no se puede cumplir, te avisamos."],
        ["¿KB o MB?", "1 MB son unos 1,000 KB. Si te piden un máximo de 0.5 MB, escribe 500."],
        ["¿Y si me piden un PDF?", "Convierte la foto en PDF y después comprime el PDF al peso que te piden. Las dos cosas se hacen aquí."],
      ],
    },
    en: {
      path: "/image/compress/",
      title: "Reduce a photo to 500 KB or less, free",
      description: "Reduce a photo to 500, 200 or 100 KB for an online form. Type the limit you were given. Free, and your photo is not uploaded.",
      heading: "Reduce the size of a photo",
      lead: "For when an online form says your photo is too large. It starts at 500 KB and you can ask for less.",
      steps: [
        "Choose one or more photos. They open with the 500 KB limit already set.",
        "If you were asked for another size, type it in “Each photo will be under (KB)”.",
        "Compare before and after, and download the JPG.",
      ],
      more: [
        ["How small can it get?", "It depends on the photo, but one from a phone usually looks fine at 200 KB. If the limit is very low, its dimensions shrink too. If the limit cannot be met, we tell you."],
        ["KB or MB?", "1 MB is about 1,000 KB. If the maximum is 0.5 MB, type 500."],
        ["What if they ask for a PDF?", "Turn the photo into a PDF and then compress the PDF to the size they ask for. You can do both here."],
      ],
    },
  },
  {
    task: "image-jpg",
    also: ["image-form", "pdf-photos", "meta-place"],
    es: {
      path: "/es/imagen/heic-a-jpg/",
      title: "Convertir HEIC a JPG gratis, muchas a la vez",
      description: "Convierte las fotos HEIC de tu iPhone a JPG para abrirlas en Windows o subirlas donde sea. Todas juntas, sin registro y sin subirlas.",
      heading: "Convertir fotos HEIC a JPG",
      lead: "Las fotos del iPhone que no abren en otra computadora o que un sitio no acepta, listas en JPG.",
      steps: [
        "Elige tus fotos HEIC, todas las que quieras.",
        "Se abren en Imagen con el formato JPG ya elegido. Si quieres, sube o baja la calidad.",
        "Descarga. Si son varias, bajan juntas en un ZIP.",
      ],
      more: [
        ["¿Qué es un archivo HEIC?", "Es el formato con el que el iPhone guarda sus fotos para que ocupen menos. JPG es más viejo y pesa más, pero lo abre cualquier aparato."],
        ["¿Pierden calidad?", "Un JPG siempre pierde un poco, y a simple vista no se nota. Si necesitas cada píxel intacto, elige PNG."],
        ["¿Conservan la fecha y la ubicación?", "No. Las copias salen sin ubicación ni datos de la cámara. Guarda también los originales si te importan esos datos."],
      ],
    },
    en: {
      path: "/image/heic-to-jpg/",
      title: "Convert HEIC to JPG, free and in bulk",
      description: "Convert iPhone HEIC photos to JPG so they open on Windows or upload anywhere. All at once, with no sign-up and no upload.",
      heading: "Convert HEIC photos to JPG",
      lead: "The iPhone photos that do not open on another computer, or that a site rejects, ready as JPG.",
      steps: [
        "Choose your HEIC photos, as many as you want.",
        "They open in Image with JPG already chosen. Raise or lower the quality if you like.",
        "Download. If there are several, they come together in a ZIP.",
      ],
      more: [
        ["What is a HEIC file?", "It is the format the iPhone uses to store photos in less space. JPG is older and heavier, but any device opens it."],
        ["Do they lose quality?", "A JPG always loses a little, and you cannot tell by eye. If you need every pixel intact, choose PNG."],
        ["Do they keep the date and location?", "No. Copies leave without location or camera data. Keep the originals too if that matters to you."],
      ],
    },
  },
  {
    task: "image-cover",
    also: ["image-mark", "meta-place", "image-form"],
    es: {
      path: "/es/imagen/tapar-caras/",
      title: "Tapar caras o pixelear una foto gratis",
      description: "Encuentra las caras de una foto y tápalas, o cubre placas, direcciones y números. Con cuadro sólido, pixeles o borroso. Sin subir la foto.",
      heading: "Tapar caras o datos en una foto",
      lead: "Encuentra las caras por ti. También puedes tapar placas, direcciones, números de tarjeta y lo que quieras.",
      steps: [
        "Elige tu foto y toca «Buscar caras».",
        "Dibuja un cuadro sobre cualquier otra cosa que quieras ocultar.",
        "Elige Sólido, Pixeles o Borroso, y descarga la copia.",
      ],
      more: [
        ["¿Qué estilo conviene?", "Para textos y números, Sólido. Lo pixelado o borroso a veces se puede adivinar; un cuadro sólido no deja nada debajo."],
        ["¿Alguien puede quitar el cuadro?", "No. La copia que descargas ya no tiene lo que había debajo. Cuida solo de compartir la copia y no la original."],
        ["¿Encuentra todas las caras?", "Casi todas las que se ven de frente. Las que están de perfil, lejos o tapadas se le pueden escapar, así que revisa antes de publicar."],
      ],
    },
    en: {
      path: "/image/blur-faces/",
      title: "Blur faces or hide data in a photo, free",
      description: "Find the faces in a photo and cover them, or hide plates, addresses and numbers. Solid, pixels or blur. Your photo is not uploaded.",
      heading: "Blur faces or hide data in a photo",
      lead: "It finds the faces for you. You can also cover plates, addresses, card numbers and anything else.",
      steps: [
        "Choose your photo and tap “Find faces”.",
        "Draw a box over anything else you want to hide.",
        "Pick Solid, Pixels or Blur, and download the copy.",
      ],
      more: [
        ["Which style should I use?", "For text and numbers, Solid. Pixels and blur can sometimes be guessed; a solid box leaves nothing underneath."],
        ["Can someone remove the box?", "No. The copy you download no longer has what was underneath. Just be careful to share the copy and not the original."],
        ["Does it find every face?", "Most of the ones facing the camera. Faces in profile, far away or partly covered can be missed, so check before you publish."],
      ],
    },
  },
  {
    task: "image-mark",
    also: ["image-cover", "pdf-photos", "image-form"],
    es: {
      path: "/es/imagen/marca-de-agua/",
      title: "Poner marca de agua a fotos y a tu INE",
      description: "Pon tu texto o logo como marca de agua en muchas fotos a la vez, o escribe para qué es la copia de tu INE. Gratis y sin subir nada.",
      heading: "Poner marca de agua a tus fotos",
      lead: "Con tu nombre, tu logo o una leyenda como «Copia para rentar departamento» sobre tu identificación.",
      steps: [
        "Elige una o varias fotos. La misma marca se pone en todas.",
        "Escribe tu texto o elige tu logo. Para una identificación, toca «Copia de identificación».",
        "Ajusta el lugar, el tamaño y la opacidad, o repítela por toda la foto, y descarga.",
      ],
      more: [
        ["¿Qué escribo en la copia de mi INE?", "Para quién es, para qué y la fecha. Por ejemplo: «Solo para contrato de renta, 5 de enero». Así la copia sirve menos si alguien intenta usarla en otra cosa."],
        ["¿Una vez o repetida?", "Repetida es más difícil de recortar o borrar, y conviene para identificaciones. Una sola en la esquina estorba menos y basta para firmar tus fotos."],
        ["¿Protege por completo?", "No. Ninguna marca de agua es imposible de quitar. Dificulta el mal uso, pero lo más seguro es enviar tu identificación solo a quien conoces."],
      ],
    },
    en: {
      path: "/image/watermark/",
      title: "Add a watermark to photos, free, in bulk",
      description: "Put your text or logo on many photos at once, or write what the copy of your ID is for. Free, no sign-up and nothing is uploaded.",
      heading: "Add a watermark to your photos",
      lead: "Your name, your logo, or a note such as “Copy for apartment rental” over your ID.",
      steps: [
        "Choose one or more photos. The same mark goes on all of them.",
        "Type your text or choose your logo. For an ID, tap “Copy of an ID”.",
        "Set the place, size and opacity, or repeat it across the photo, and download.",
      ],
      more: [
        ["What should I write on a copy of my ID?", "Who it is for, what it is for and the date. For example: “Only for rental agreement, January 5”. The copy is then less useful for anything else."],
        ["Once or repeated?", "Repeated is harder to crop or erase, and better for IDs. A single one in a corner gets in the way less and is enough to sign your photos."],
        ["Is it full protection?", "No. No watermark is impossible to remove. It makes misuse harder, but the safest thing is to send your ID only to people you know."],
      ],
    },
  },
  {
    task: "video-whatsapp",
    also: ["video-cut", "voice-video", "drop-files"],
    es: {
      path: "/es/video/comprimir-para-whatsapp/",
      title: "Comprimir un video para WhatsApp gratis",
      description: "Baja un video a menos de 16 MB para enviarlo por WhatsApp como video. Sin marca de agua, sin registro y sin subirlo a ningún sitio.",
      heading: "Comprimir un video para WhatsApp",
      lead: "Queda en MP4 y en menos de 16 MB, para enviarlo como video y no como documento.",
      steps: [
        "Elige tu video, pese lo que pese. MP4, MOV, WebM o MKV.",
        "Se abre con la meta «WhatsApp» ya elegida. Si sobra algo al principio o al final, recórtalo: así queda mejor calidad.",
        "Descarga el MP4 y envíalo desde tu galería.",
      ],
      more: [
        ["¿Se va a ver bien?", "Depende de cuánto dure. En 16 MB, un minuto se ve muy bien y diez minutos se ven mal. Si es largo, recorta lo que no haga falta o súbele el peso máximo."],
        ["¿Y si no quiero perder calidad?", "Envíalo como documento: WhatsApp no lo vuelve a comprimir. También puedes pasarlo directo a otro teléfono o computadora con Drop."],
        ["¿Cuánto tarda?", "El trabajo lo hace tu equipo, así que depende de él y del largo del video. No tienes que esperar a que suba ni a que baje."],
      ],
    },
    en: {
      path: "/video/compress-for-whatsapp/",
      title: "Compress a video for WhatsApp, free",
      description: "Bring a video under 16 MB to send it on WhatsApp as a video. No watermark, no sign-up and no upload to any site.",
      heading: "Compress a video for WhatsApp",
      lead: "It becomes an MP4 under 16 MB, so you can send it as a video and not as a document.",
      steps: [
        "Choose your video, whatever its size. MP4, MOV, WebM or MKV.",
        "It opens with the “WhatsApp” goal already chosen. If there is something to spare at the start or end, trim it: the quality will be better.",
        "Download the MP4 and send it from your gallery.",
      ],
      more: [
        ["Will it look good?", "It depends on how long it is. In 16 MB, one minute looks very good and ten minutes look poor. If it is long, trim what you do not need or raise the maximum size."],
        ["What if I do not want to lose quality?", "Send it as a document: WhatsApp does not compress it again. You can also pass it straight to another phone or computer with Drop."],
        ["How long does it take?", "Your device does the work, so it depends on it and on the length of the video. You do not have to wait for an upload or a download."],
      ],
    },
  },
  {
    task: "video-cut",
    also: ["video-whatsapp", "video-gif", "voice-video"],
    es: {
      path: "/es/video/recortar/",
      title: "Recortar un video gratis, sin marca de agua",
      description: "Corta el principio y el final de un video al instante y sin perder calidad. Sin marca de agua, sin registro y sin subirlo.",
      heading: "Recortar un video",
      lead: "Quédate con la parte que importa. No se vuelve a comprimir: es casi instantáneo y conserva la calidad.",
      steps: [
        "Elige tu video. Se abre con «Solo recortar» listo.",
        "Arrastra los extremos de la tira, o reproduce y toca «Empezar aquí» y «Terminar aquí».",
        "Descarga el tramo, en el mismo formato que el original.",
      ],
      more: [
        ["¿Puedo quitar un pedazo de en medio?", "Aquí se conserva un solo tramo. Para quitar partes de en medio, hoy esa función está solo para lo que grabas con Grabar."],
        ["¿Sirve para audio?", "Sí. Abre un MP3, una nota de voz o una canción y se recorta igual."],
        ["¿También puedo cambiar el encuadre?", "Sí, con «Encuadrar». En ese caso el video sí se vuelve a comprimir, porque cambia cada cuadro."],
      ],
    },
    en: {
      path: "/video/trim/",
      title: "Trim a video free, with no watermark",
      description: "Cut the start and end of a video in an instant and with no loss of quality. No watermark, no sign-up and no upload.",
      heading: "Trim a video",
      lead: "Keep the part that matters. It is not compressed again, so it is almost instant and keeps its quality.",
      steps: [
        "Choose your video. It opens with “Just trim” ready.",
        "Drag the ends of the strip, or play it and tap “Start here” and “End here”.",
        "Download that part, in the same format as the original.",
      ],
      more: [
        ["Can I remove a piece from the middle?", "This keeps one single part. Removing parts from the middle is only available today for what you record with Record."],
        ["Does it work with audio?", "Yes. Open an MP3, a voice note or a song and trim it the same way."],
        ["Can I change the framing too?", "Yes, with “Crop”. The video is then compressed again, because every frame changes."],
      ],
    },
  },
  {
    task: "video-sound",
    also: ["voice-text", "audio-stems", "audio-cut"],
    es: {
      path: "/es/video/a-mp3/",
      title: "Convertir un video a MP3 gratis",
      description: "Saca el audio de un video y guárdalo en MP3. También convierte notas de voz, M4A, OGG y WAV. Muchos a la vez, sin subirlos.",
      heading: "Convertir un video a MP3",
      lead: "Saca el sonido de tus videos y guárdalo en MP3. También sirve con notas de voz, M4A, OGG, WAV y FLAC.",
      steps: [
        "Elige uno o varios videos o audios.",
        "Se abren con «Sacar el audio» elegido. Si solo quieres una parte, recórtala.",
        "Descarga el MP3. Si son varios, bajan juntos.",
      ],
      more: [
        ["¿Puedo pegar un enlace de YouTube?", "No. Holi trabaja con los archivos que ya tienes en tu equipo y no descarga videos de otros sitios."],
        ["¿Qué calidad elijo?", "192 kbps está bien para casi todo. Para voz basta con 96 y ocupa la mitad. Subirla a 320 no mejora un audio que ya venía comprimido."],
        ["¿Puedo pasar el audio a texto?", "Sí, con Transcribir. Ni siquiera hace falta sacar antes el MP3: también abre el video."],
      ],
    },
    en: {
      path: "/video/to-mp3/",
      title: "Convert a video to MP3, free",
      description: "Take the sound out of a video and save it as MP3. It also converts voice notes, M4A, OGG and WAV. Many at once, no upload.",
      heading: "Convert a video to MP3",
      lead: "Take the sound out of your videos and save it as MP3. It also works with voice notes, M4A, OGG, WAV and FLAC.",
      steps: [
        "Choose one or more videos or recordings.",
        "They open with “Get the audio” chosen. If you only want a part, trim it.",
        "Download the MP3. If there are several, they come together.",
      ],
      more: [
        ["Can I paste a YouTube link?", "No. Holi works with files you already have on your device and does not download videos from other sites."],
        ["Which quality should I pick?", "192 kbps is fine for almost anything. For speech 96 is enough and takes half the space. Going up to 320 does not improve sound that was already compressed."],
        ["Can I turn the sound into text?", "Yes, with Transcribe. You do not even need the MP3 first: it opens the video too."],
      ],
    },
  },
  {
    task: "video-gif",
    also: ["video-cut", "video-whatsapp", "record-screen"],
    es: {
      path: "/es/video/a-gif/",
      title: "Convertir un video en GIF, sin marca de agua",
      description: "Elige unos segundos de un video y conviértelos en GIF. Ajusta el ancho y los cuadros por segundo. Gratis y sin marca de agua.",
      heading: "Convertir un video en GIF",
      lead: "Elige los segundos que quieras y descárgalos como una animación que se repite sola.",
      steps: [
        "Elige tu video. Se abre con «GIF» listo.",
        "Recorta el tramo: de dos a seis segundos es lo ideal.",
        "Elige el ancho y los cuadros por segundo, y descarga.",
      ],
      more: [
        ["¿Por qué pesa tanto mi GIF?", "Es un formato antiguo que guarda casi cada cuadro completo. Para que pese menos, acórtalo, baja el ancho a 320 o 480 y usa 10 cuadros por segundo."],
        ["¿Tiene sonido?", "No, ningún GIF tiene sonido. Si lo necesitas, recorta el video y compártelo en MP4: además pesa menos."],
        ["¿Puedo hacer un GIF de mi pantalla?", "Sí. Grábala primero con Grabar y luego convierte esa grabación aquí."],
      ],
    },
    en: {
      path: "/video/to-gif/",
      title: "Turn a video into a GIF, with no watermark",
      description: "Pick a few seconds of a video and turn them into a GIF. Set its width and frames per second. Free, with no watermark.",
      heading: "Turn a video into a GIF",
      lead: "Pick the seconds you want and download them as an animation that loops by itself.",
      steps: [
        "Choose your video. It opens with “GIF” ready.",
        "Trim the part you want: two to six seconds is ideal.",
        "Set the width and the frames per second, and download.",
      ],
      more: [
        ["Why is my GIF so large?", "It is an old format that stores almost every frame whole. To make it lighter, shorten it, lower the width to 320 or 480 and use 10 frames per second."],
        ["Does it have sound?", "No, no GIF has sound. If you need it, trim the video and share it as MP4: it is lighter too."],
        ["Can I make a GIF of my screen?", "Yes. Record it first with Record and then convert that recording here."],
      ],
    },
  },
  {
    task: "audio-stems",
    also: ["audio-cut", "audio-mp3", "voice-text"],
    es: {
      path: "/es/audio/separar-voz/",
      title: "Quitar la voz de una canción gratis",
      description: "Separa la voz y la música de una canción para hacer karaoke o una pista. Descarga las dos partes, sin registro y sin límite de canciones.",
      heading: "Quitar la voz de una canción",
      lead: "Separa una canción en dos archivos: solo la música, para karaoke, y solo la voz.",
      steps: [
        "Elige una canción o un video.",
        "Se abre con «Separar voz y música» elegido. Decide si guardas la voz, la música o ambas.",
        "Descarga. Antes puedes escuchar cómo quedó cada parte.",
      ],
      more: [
        ["¿Qué tan bien separa?", "Funciona mejor con canciones grabadas en estudio. Si hay coros, eco o público, puede quedar un rastro de voz en la música."],
        ["¿Separa la batería y el bajo?", "No, solo la voz por un lado y toda la música por el otro."],
        ["¿Por qué tarda la primera vez?", "Porque descarga unos 40 MB del programa que separa. Se queda en tu navegador y las siguientes canciones ya no esperan eso. Tu canción no se sube."],
      ],
    },
    en: {
      path: "/audio/vocal-remover/",
      title: "Vocal remover: split vocals and music, free",
      description: "Split the vocals and music of a song to make karaoke or a backing track. Download both parts, no sign-up and no limit of songs.",
      heading: "Remove the vocals from a song",
      lead: "Split a song into two files: just the music, for karaoke, and just the vocals.",
      steps: [
        "Choose a song or a video.",
        "It opens with “Split voice and music” chosen. Decide whether to keep the vocals, the music or both.",
        "Download. You can listen to each part first.",
      ],
      more: [
        ["How well does it work?", "It works best with studio recordings. With backing vocals, echo or an audience, a trace of the voice can stay in the music."],
        ["Does it split drums and bass?", "No, only the vocals on one side and all the music on the other."],
        ["Why is the first time slower?", "Because it downloads about 40 MB of the program that does the split. It stays in your browser, so the next songs do not wait for that. Your song is not uploaded."],
      ],
    },
  },
  {
    task: "scan-text",
    also: ["scan-pdf", "pdf-photos", "image-cover"],
    es: {
      path: "/es/escanear/foto-a-texto/",
      title: "Sacar el texto de una foto gratis (OCR)",
      description: "Pasa a texto la foto de un libro, un recibo o una hoja impresa, para copiarlo o corregirlo. En español e inglés, sin registro.",
      heading: "Sacar el texto de una foto",
      lead: "Toma foto a un libro, un recibo o una hoja impresa y copia lo que dice, sin volver a escribirlo.",
      steps: [
        "Elige tus fotos. Escanear encuentra cada hoja, la endereza y le quita las sombras.",
        "Elige el idioma y toca «Sacar el texto».",
        "Corrige lo que haga falta, y cópialo o descárgalo en TXT.",
      ],
      more: [
        ["¿Lee letra a mano?", "Muy poco. Está hecho para texto impreso, y con buena luz y la hoja plana acierta mucho más."],
        ["¿Puedo guardar un PDF en el que se pueda buscar?", "Sí. Activa «Texto que se puede buscar» y descarga el PDF: se ve como la foto, pero puedes buscar y copiar."],
        ["¿Qué se descarga la primera vez?", "El lector, unos 4 MB. Trabaja en tu navegador, así que tus hojas no se suben."],
      ],
    },
    en: {
      path: "/scan/image-to-text/",
      title: "Image to text: copy the text of a photo, free",
      description: "Turn a photo of a book, a receipt or a printed page into text you can copy and correct. English and Spanish, no sign-up.",
      heading: "Get the text from a photo",
      lead: "Photograph a book, a receipt or a printed page and copy what it says, without typing it again.",
      steps: [
        "Choose your photos. Scan finds each page, straightens it and removes the shadows.",
        "Pick the language and tap “Get the text”.",
        "Fix what needs fixing, then copy it or download it as TXT.",
      ],
      more: [
        ["Does it read handwriting?", "Very little. It is made for printed text, and it does much better with good light and a flat page."],
        ["Can I save a PDF I can search?", "Yes. Turn on “Searchable text” and download the PDF: it looks like the photo, but you can search and copy."],
        ["What is downloaded the first time?", "The reader, about 4 MB. It works in your browser, so your pages are not uploaded."],
      ],
    },
  },
  {
    task: "voice-video",
    also: ["voice-srt", "video-whatsapp", "video-cut"],
    es: {
      path: "/es/transcribir/subtitulos/",
      title: "Poner subtítulos a un video gratis",
      description: "Crea los subtítulos de un video, corrígelos y pégalos en la imagen, o descárgalos en SRT. Sin marca de agua y sin subir el video.",
      heading: "Poner subtítulos a un video",
      lead: "Escucha tu video, escribe los subtítulos y los pega en la imagen. Tú corriges lo que haga falta.",
      steps: [
        "Elige tu video y toca «Transcribir».",
        "Corrige el texto y elige el estilo, el color, el tamaño y la altura.",
        "Descarga el video con los subtítulos puestos, o un SRT para YouTube y CapCut.",
      ],
      more: [
        ["¿Qué tan bien entiende el español?", "Bien, pero no perfecto: los nombres propios y el ruido son lo que más falla. La opción «Precisa» se equivoca más o menos la mitad que la «Rápida», y tarda más."],
        ["¿Pegados o en SRT?", "Pegados, para WhatsApp, Reels y TikTok. En SRT, para YouTube, porque ahí cada quien los puede encender, apagar o traducir."],
        ["¿Qué se descarga la primera vez?", "El programa que entiende la voz: 77 MB en «Rápida» y 249 MB en «Precisa». Se queda en tu navegador, y tu video no se sube."],
      ],
    },
    en: {
      path: "/transcribe/subtitles/",
      title: "Add subtitles to a video, free",
      description: "Create the subtitles of a video, fix them and put them on the picture, or download an SRT. No watermark and no upload.",
      heading: "Add subtitles to a video",
      lead: "It listens to your video, writes the subtitles and puts them on the picture. You fix whatever needs fixing.",
      steps: [
        "Choose your video and tap “Transcribe”.",
        "Correct the text and pick the style, color, size and height.",
        "Download the video with the subtitles on it, or an SRT for YouTube and CapCut.",
      ],
      more: [
        ["How good is it?", "Good, but not perfect: names and background noise cause most mistakes. “Accurate” makes fewer than “Fast”, and takes longer."],
        ["On the video or as SRT?", "On the video for WhatsApp, Reels and TikTok. As SRT for YouTube, where each viewer can turn them on, off or translate them."],
        ["What is downloaded the first time?", "The program that understands speech: 77 MB for “Fast” and 249 MB for “Accurate”. It stays in your browser, and your video is not uploaded."],
      ],
    },
  },
  {
    task: "qr-wifi",
    also: ["qr-link", "qr-whatsapp", "qr-bulk"],
    es: {
      path: "/es/qr/wifi/",
      title: "Código QR para compartir tu wifi, gratis",
      description: "Haz un código QR de tu wifi para que tus visitas se conecten sin escribir la contraseña. Con cartel para imprimir, gratis y sin caducar.",
      heading: "Código QR de tu wifi",
      lead: "Tus visitas apuntan la cámara y se conectan, sin que tengas que dictar la contraseña.",
      steps: [
        "Escribe el nombre de tu red, tal como aparece en tu teléfono, y la contraseña.",
        "Dale tu estilo: color, forma, logo y un texto como «Conéctate».",
        "Elige la vista «Cartel», expórtalo en PDF e imprímelo.",
      ],
      more: [
        ["¿Es seguro?", "Tu contraseña va dentro del código, así que cualquiera que lo escanee la obtiene. Ponlo donde solo lo vean tus visitas y, en un negocio, usa una red de invitados."],
        ["¿Caduca?", "No. El código no pasa por ningún servidor. Solo deja de servir si cambias el nombre de la red o la contraseña."],
        ["¿Funciona en todos los teléfonos?", "En iPhone y en los Android de los últimos años basta con abrir la cámara. En uno más viejo puede hacer falta una aplicación para leer códigos."],
      ],
    },
    en: {
      path: "/qr/wifi/",
      title: "Wi-Fi QR code: share your network, free",
      description: "Make a QR code for your Wi-Fi so guests connect without typing the password. With a sign to print, free, and it never expires.",
      heading: "QR code for your Wi-Fi",
      lead: "Your guests point their camera and connect, and you never have to spell out the password.",
      steps: [
        "Type the name of your network, exactly as your phone shows it, and the password.",
        "Give it your style: color, shape, logo and a text such as “Connect”.",
        "Choose the “Sign” view, export it as PDF and print it.",
      ],
      more: [
        ["Is it safe?", "Your password is inside the code, so anyone who scans it gets it. Put it where only your guests can see it and, in a business, use a guest network."],
        ["Does it expire?", "No. The code does not go through any server. It only stops working if you change the network name or the password."],
        ["Does it work on every phone?", "On iPhone, and on Android phones from recent years, opening the camera is enough. An older one may need an app to read codes."],
      ],
    },
  },
  {
    task: "qr-whatsapp",
    also: ["qr-page", "qr-contact", "qr-bulk"],
    es: {
      path: "/es/qr/whatsapp/",
      title: "Código QR para WhatsApp gratis, con tu logo",
      description: "Haz un código QR que abre un chat contigo en WhatsApp, con un mensaje ya escrito. Para tu negocio, con logo y sin caducar.",
      heading: "Código QR que abre tu WhatsApp",
      lead: "Tus clientes lo escanean y te escriben, sin guardar tu número y con el mensaje ya empezado.",
      steps: [
        "Escribe tu teléfono con la clave de país. Para México es 52.",
        "Si quieres, agrega un mensaje, como «Hola, quiero hacer un pedido».",
        "Ponle tu color y tu logo, y expórtalo en PNG para redes o en PDF para imprimir.",
      ],
      more: [
        ["¿Quién ve mi número?", "Cualquiera que escanee el código. Si es para un negocio, conviene usar un número de trabajo."],
        ["¿Qué tamaño imprimo?", "Al menos 2 cm para una tarjeta. En un cartel, más o menos un décimo de la distancia desde la que lo van a escanear: 20 cm si están a 2 metros."],
        ["¿Y si cambio de número?", "Un código fijo ya no serviría. Si crees que puede cambiar, haz uno editable: apunta a un enlace que puedes modificar después de imprimirlo."],
      ],
    },
    en: {
      path: "/qr/whatsapp/",
      title: "WhatsApp QR code with your logo, free",
      description: "Make a QR code that opens a WhatsApp chat with you, with a message already typed. For your business, with a logo, and it never expires.",
      heading: "QR code that opens your WhatsApp",
      lead: "Your customers scan it and write to you, without saving your number and with the message already started.",
      steps: [
        "Type your phone number with its country code, such as 1 for the United States or 52 for Mexico.",
        "Add a message if you like, such as “Hi, I would like to place an order”.",
        "Give it your color and logo, and export it as PNG for social media or PDF for print.",
      ],
      more: [
        ["Who sees my number?", "Anyone who scans the code. For a business, a work number is a better idea."],
        ["What size should I print?", "At least 2 cm (0.8 in) on a card. On a sign, about a tenth of the distance people will scan it from: 20 cm (8 in) if they stand 2 m (6 ft) away."],
        ["What if I change my number?", "A fixed code would stop working. If it may change, make an editable one: it points to a link you can change after printing it."],
      ],
    },
  },
];

/** What the page says in a language, if it has one: the languages after the first two say it in `i18n/<language>/landings.ts`. */
export const copyOf = (landing: Landing, lang: Lang): Copy | undefined =>
  !tasksOf(lang).some((task) => task.id === landing.task) ? undefined : lang === "en" || lang === "es" ? landing[lang] : PACKS?.[lang].landings[landing.task];
/** The same page in each language that has it. */
export const landingPaths = (landing: Landing): Partial<Record<Lang, string>> =>
  Object.fromEntries(LANGS.map(({ id }) => [id, copyOf(landing, id)?.path]).filter(([, path]) => path));
/** Where to send someone who is still looking: the page of the task if it has one, or the tool ready for it. */
export const hrefOf = (task: Task, lang: Lang): string => {
  const own = LANDINGS.find((item) => item.task === task.id);
  return (own && copyOf(own, lang)?.path) ?? linkOf(task, lang);
};
