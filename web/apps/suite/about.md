# holi-suite

La web nueva de holi.tools, en un solo origen: portada, PDF, Image, Video, QR, Scan, Comparar, Grabar, Drop, Chat y Metadata.

- Todo corre en el navegador. Los códigos guardados viven en IndexedDB (`holi-qr`) y se respaldan en un JSON.
- `src/lib/qr/scene.ts` describe el dibujo una sola vez. La vista previa, los cinco formatos y la revisión salen de ahí.
- El trazo de los códigos y del texto lo hace `crates/wasm/wasm-qr-paths`; la lectura, `wasm-qr-reader`, que solo se descarga al usarla.
- El PDF es vectorial y se escribe en `src/lib/qr/pdf.ts`.


## Image y Metadata

- `/image/` comprime en varios workers: MozJPEG, WebP y AVIF (`@jsquash/*`) y PNG con `crates/wasm/wasm-png`. Las decisiones sin píxeles están en `src/lib/image/plan.ts`.
- `/metadata/` lee y limpia sin recomprimir: JPG, PNG, WebP, HEIC, AVIF, MP4, MOV, PDF, Office, OpenDocument y MP3. Cada copia limpia se vuelve a leer antes de ofrecerla. Acepta carpetas enteras (`takeFiles(add, { folders: true })`, `scripts/folders.ts`): omite los archivos ocultos del sistema, conserva las subcarpetas en el ZIP y separa la descarga en varios ZIP si pasa de `ZIP_LIMIT`.
- Las herramientas que trabajan con una lista de archivos comparten `src/styles/files.css` y `src/scripts/files.ts`.
- Herramientas sobre la foto (`src/scripts/image/image.ts`): recortar con medidas para redes, tapar, fondo y marca de agua. Orden al exportar: recorte sin fondo, zonas tapadas, marca.
- Fondo y caras: `vision.worker.ts` corre los modelos de `public/models/` con `crates/wasm/wasm-vision` (RTen, 0.9 MB comprimido). MODNet para personas (6.8 MB), IS-Net para objetos (45.6 MB en dos partes, porque Cloudflare Pages no acepta más de 25 MiB por archivo) y YuNet para caras (0.2 MB). Se descargan solo al usarlos. Si cambia un modelo, cambia el número de su nombre: se guardan un año en caché.
- `matte.ts` lleva la máscara al tamaño real y quita el color del fondo viejo de los bordes.
- `/image/id-photo/` hace fotos para documentos. Medidas y geometría en `documents.ts`; al agregar un país, usa solo medidas que publique su autoridad y marca `strict` si no acepta cambios digitales.

## Grabar

- `/record/` y `/es/grabar/`. Pantalla (con su sonido) y cámara o voz se graban en dos archivos con `MediaRecorder`; por eso la cámara se mueve o se quita después.
- Cada dos segundos se guarda un trozo en IndexedDB (`holi-record`). Al terminar, `render.worker.ts` los ordena en un archivo del almacenamiento privado (OPFS). Si la pestaña se cierra, la grabación aparece en la lista al volver.
- `src/lib/record/edit.ts` decide cortes, silencios, posición de la cámara y tamaños, sin tocar el navegador. La vista previa y la exportación usan las mismas cuentas.
- Exportar usa Mediabunny y WebCodecs en un worker. Si nada cambia la imagen, se copia sin volver a comprimir. Los codificadores AAC y MP3 solo se descargan si el navegador no trae el suyo.
- `_headers` debe permitir `microphone=(self)`.
## Scan

- `/scan/` convierte fotos de hojas en PDF o JPG. Flujo: foto o cámara → memoria → descarga. Nada se guarda ni se envía; solo los ajustes quedan en `localStorage` (`holi.scan`).
- `src/lib/scan/detect.ts` busca la hoja en una copia de 360 px: bordes, líneas y el mejor cuadrilátero, ajustado al final a menos de un píxel. Si no está seguro devuelve `null` y la pantalla pide revisar las esquinas.
- `geometry.ts` deduce la proporción real de la hoja por la perspectiva; cerca de carta o A4 usa la medida exacta. `warp.ts` endereza y `clean.ts` quita sombras.
- `scan.worker.ts` hace todo el trabajo con píxeles, una hoja a la vez. La cámara usa otro worker para el contorno en vivo.
- `pdf.ts` guarda JPEG o un bit por píxel (Tinta) y, si se pide, el texto invisible encima.
- `read.ts` usa Tesseract. El lector y los idiomas salen de este mismo sitio (`/ocr/` se copia de npm al compilar) y se descargan solo al pedir texto: unos 4 MB.
- Sus textos en inglés están en `src/lib/i18n/scan.ts`.

## Holi PDF

- El taller de PDF es uno solo con trece entradas (`PDF_TABS` en `site.ts`; las que llevan `true` esperan en el menú "Más"). Cambiar de sección conserva los archivos abiertos, y todo se puede combinar en una descarga.
- Motor: `crates/core/holi-pdf` (Rust, sobre `lopdf`), sin navegador ni interfaz, con `crates/wasm/wasm-pdf` como puente. PDF.js solo dibuja las páginas en pantalla; nunca escribe el resultado.
- `src/lib/pdf/plan.ts` tiene las decisiones sin píxeles ni navegador, y sus pruebas. `pdf.worker.ts` hace el trabajo y `engine.ts` es la puerta.
- Para terminar en PDF desde otra herramienta: `photosToPdf(fotos, papel, avance)` de `src/lib/pdf/engine.ts`. Un JPG entra sin recomprimir, derecho y sin su ubicación.
- Comprimir solo toca imágenes: el texto queda como texto. "Peso máximo" busca la mejor calidad que quepa.
- "Banco a Excel" pasa estados de cuenta a XLSX o CSV. `src/lib/pdf/bank.ts` recibe palabras con su lugar en la página, busca los nombres de las columnas y sigue el saldo renglón por renglón; solo dice que cuadra si los saldos impresos lo prueban de principio a fin; si deja fuera una cantidad o mueve una de columna sin totales que lo confirmen, avisa. `sheet.ts` escribe el Excel. Probado con ejemplos inventados de cinco bancos y con estados públicos reales de BBVA (2), Banorte y Banamex, que cuadran al centavo. De Santander solo hubo uno real sin movimientos, y de HSBC solo un escaneo: falta probarlos con originales. No lee escaneos ni tarjetas de crédito. El repositorio es público: ahí no van estados de cuenta reales.
- Límites: al quitar o mezclar páginas se pierde el etiquetado de accesibilidad; una firma electrónica certificada deja de valer y la pantalla lo avisa.
- Las letras de firma se cargan con `FontFace`, no con CSS: Astro borra el CSS de un `import()` y luego da 404.
- Lo que se escribe sobre las páginas (números, marcas de agua, texto leído) son líneas de `ink.ts`, no imágenes: el archivo casi no crece y se ve igual en pantalla (`#written`, un SVG) y en el resultado.
- **Tachar:** una página con zonas tapadas se convierte en imagen a 200 ppp sin lo de abajo (`prepare.ts`), y el archivo entero pierde sus datos ocultos, marcadores y adjuntos (`scrub`). Nunca dibujar un rectángulo encima del texto original. Lo que se busca se tapa con el lugar exacto de cada letra (`lettersOf`), no midiendo con otra fuente; si el dibujo no coincide con el texto, se tapa de más. En escaneos se tapa la palabra entera, estirada hasta donde llega su tinta en la imagen (`snug.ts`), porque la caja del lector corta puntas y letras; los patrones aceptan errores del lector (`LOOSE`) y la página avisa que puede faltar algo.
- **Leer escaneos** usa el lector de Scan (`scan/read.ts`) y guarda el texto invisible encima. Un PDF cuyo texto son símbolos sin sentido (`garbled`) se trata como escaneo.
- **PDF a Word:** `inside.ts` saca letras, imágenes y líneas; `word.ts` arma párrafos y tablas, y `docx.ts` escribe el archivo. Sigue el orden de lectura, no la posición exacta: dos columnas salen como una y los diagramas hechos con trazos se pierden.
- **Expediente para un trámite** (`/pdf/application/`, `/es/pdf/tramite/`) es una página aparte: `views/Pack.astro`, `scripts/pdf/pack.ts` y las decisiones en `lib/pdf/pack.ts`. Usa el mismo motor con el nivel `target`. No afirmar qué pide cada trámite: la lista la arma la persona.
- `cargo run -p holi-pdf --example arrange -- salida.pdf entradas…` une archivos sin navegador, útil para comparar.

## Listas

- `/excel/clean-list/`, `merge-lists`, `compare-lists` y `to-contacts` son la misma pantalla (`src/views/Lists.astro`) con otra invitación y otro punto de partida. Flujo: archivo → memoria → descarga. Solo los ajustes quedan en `localStorage` (`holi.lists`).
- Las celdas viven en `src/lib/lists/lists.worker.ts`; la pantalla pide los renglones que se ven (`src/scripts/lists/table.ts`). Medido aquí con 100,000 renglones y 5 columnas: abre en 3.3 s y cambiar la regla de repetidos tarda 0.4 s.
- `read.ts` abre XLSX, XLS (1997 a 2003), ODS, CSV, tablas HTML y XML llamadas .xls. Decide por el contenido, no por el nombre. Otras herramientas pueden usar `openTable(archivo)` y `findHeader(renglones)`. No abre XLSB, Excel 95 ni archivos con contraseña.
- Un número con formato conserva su formato (`Styled` en `cell.ts`), así no se pierden fechas, moneda ni los ceros de un código postal.
- `plan.ts` va de lo leído a lo que se guarda: juntar, arreglar, cambios a mano, repetidos y orden. Todo lo que decide la persona está en `Recipe`, pequeño y sin celdas; por eso se puede deshacer. `kind.ts` reconoce columnas y `fix.ts` las arregla.
- Nada dudoso se cambia: se marca para revisar. Los nombres parecidos siempre se preguntan. Se muestran hasta 300 pares, y en listas enormes puede quedar alguno sin comparar.
- Para otro país, agrega su entrada en `COUNTRIES` con sus dígitos y la forma de escribirlos.
- El Excel se escribe con `src/lib/pdf/sheet.ts`, que comparte con los estados de cuenta.

## Documentos

Currículum (`/es/documentos/curriculum/`) y cotización, recibo y nota de venta (`/es/documentos/cotizacion/`, `recibo/`, `nota-de-venta/`), dentro de la familia Documentos.

- **Motor**: Typst dentro de `crates/wasm/wasm-docs` (`@holi/wasm-docs`, unos 23 MB y 8 MB comprimido). Baja la primera vez que se abre la página y corre en un worker (`src/lib/docs/docs.worker.ts`), que solo dibuja la última versión pedida. `pkg` no va en git: `wasm-pack build --target web --release` en esa carpeta. Cloudflare Pages no acepta archivos de más de 25 MiB: revisa el tamaño al subir Typst de versión.
- **Diseños**: `src/lib/docs/designs/*.typ`. Lo que escribe la persona viaja siempre como datos (`data.json`), nunca como código. `base.typ` tiene lo común: espacio (`gap`), pie de página cuando hay más de una, nombres largos y direcciones que no se cortan.
- **Acomodar a la hoja**: el worker prueba espacios más chicos o más grandes hasta que el currículum llena la página o ahorra una.
- **Vista previa**: cada pieza es un enlace `#campo` que lleva a donde se escribe (`data-at`). El PDF final no los tiene.
- **Dinero**: todas las sumas van en centavos (`sale.ts`), con la cantidad en letra en español e inglés. Ninguno de estos documentos es una factura fiscal, y la página lo dice.
- **Guardado**: IndexedDB `holi-docs` de ese navegador, con copia para descargar y volver a abrir. Los datos del negocio y el folio siguiente pasan al documento nuevo.
- **Letras**: `public/fonts/docs`, recortadas a los alfabetos latinos. Un nombre en otro alfabeto no saldría.

## Chat

- `/chat/` pasa una exportación de WhatsApp (ZIP, o el TXT con sus archivos sueltos) a PDF. Flujo: archivo → memoria → descarga. No guarda nada.
- `src/lib/chat/zip.ts` lee solo el índice del ZIP; cada foto se abre cuando hace falta, así caben exportaciones más grandes que la memoria.
- `parse.ts` entiende los formatos de Android y iPhone sin depender del idioma para fechas y adjuntos. Los avisos, omitidos, borrados y editados sí van por idioma: agrega ahí las frases nuevas, con su prueba. Si día y mes se pueden leer de dos formas, decide el orden de los mensajes y, si no alcanza, la pantalla pregunta.
- `layout.ts` reparte los mensajes en páginas y `paint.ts` los dibuja sobre un lápiz: el de la vista previa pinta en un canvas y el de `pdf.ts` escribe el archivo. Un cambio de diseño se hace una sola vez.
- El texto va con Onest (`public/fonts/onest-*.ttf`, incluida en el PDF). Los emojis y las escrituras que Onest no tiene los dibuja el navegador y van como imagen con texto invisible encima, para buscar y copiar.
- Los videos muestran un cuadro, que toma la página porque un worker no puede abrirlos. Las notas de voz muestran su duración.
- WhatsApp no dice quién exportó: en un chat de dos se deduce por el nombre del archivo y en grupos se elige.
- No promete validez legal, y así lo dice la pantalla.

## Comparar

- `/documents/compare/` marca lo que cambió entre dos versiones: DOCX, ODT, PDF, texto pegado o en archivo, y fotos o escaneos. Flujo: archivo → memoria → descarga. No guarda nada salvo la vista elegida (`holi.compare`).
- Cada lector entrega lo mismo: una lista de párrafos (`Block`, en `src/lib/compare/blocks.ts`) con su número aparte del texto. Por eso se puede comparar un Word contra un PDF, y una cláusula nueva no marca como cambiadas todas las que renumera.
- `diff.ts` no toca el navegador. Alinea párrafos (también divididos o juntados), compara palabra por palabra y al final busca los que cambiaron de lugar. `compareText` devuelve tramos que cubren los dos textos completos: las pruebas lo comprueban con miles de textos al azar.
- `word.ts` lee DOCX y ODT y escribe el Word con control de cambios sobre el archivo nuevo, sin rehacerlo: aceptar todo deja el texto nuevo y rechazar todo, el anterior. Los cambios que el archivo ya traía se dan por aceptados y la pantalla lo avisa.
- `pages.ts` arma párrafos con las palabras sueltas de un PDF: quita encabezados repetidos y números de página, une líneas y celdas partidas, y lee dos columnas en orden.
- Los escaneos usan el lector de Scan (`lib/scan/read.ts`), después de borrar las líneas de las tablas, y se comparan sin acentos.
- Límites: compara texto, no diseño, imágenes ni firmas. No abre `.doc` ni RTF. En el Word con control de cambios, un párrafo movido sale como quitado y agregado, y los encabezados que se quitaron no aparecen.

## Facturas

`/es/excel/facturas-cfdi/` abre los XML del SAT (CFDI 3.2, 3.3 y 4.0, pagos, nómina, retenciones y Carta Porte), sueltos, en carpetas o en ZIP dentro de ZIP, y da un PDF de cada uno y un Excel con totales. Todo corre en `lib/invoices/invoices.worker.ts`; nada se sube.

- `cfdi.ts` lee la factura a un modelo en centavos. `books.ts` hace las cuentas para un RFC: quita repetidas, cruza las PPD con sus complementos de pago y calcula el IVA por mes según cuándo se cobró o pagó. `excel.ts` escribe las hojas y `page.ts` dibuja el PDF y la vista previa con las mismas instrucciones.
- No se cuentan las canceladas ni las sustituidas (relación 04). Si están canceladas solo se sabe con el TXT de Metadata del SAT, que la persona puede agregar: la página no consulta al SAT.
- Los sellos se imprimen, no se validan. La clave de la forma de pago "en efectivo" y el límite de $2,000 solo dan un aviso; no es asesoría fiscal.
- El PDF escribe todo complemento que no conoce como etiquetas y valores, para no callar datos.
- `catalogs.json` y `units.json` salen de los catálogos del SAT. Cuando el SAT agregue una clave, la página muestra la clave sola.
- Las pruebas usan `samples.ts`, con personas y RFC inventados. **Nunca subir facturas reales: el repositorio es público.**

## Idiomas y páginas

- Seis idiomas: inglés en `/`, y español, portugués de Brasil, francés, alemán e italiano en su carpeta. **Cómo agregar una herramienta en todos, cómo agregar otro idioma y qué términos usa la gente en cada uno: [`src/lib/i18n/languages.md`](src/lib/i18n/languages.md).** Léelo antes de crear una pantalla.
- El texto en español es la clave. En scripts y workers se usa `t("…")`; en páginas, `say(lang)`. TypeScript avisa si falta una traducción en cualquier idioma. Un worker que escribe textos se inicia con `speaker(…)`.
- `src/lib/site.ts` lista cada página en inglés y español; las demás están en `src/lib/i18n/<idioma>/pages.ts`. De ahí salen menús, canonical, hreflang, sitemap y `llms.txt`. Usa `has`, `pathOf` y `pageOf`: una página puede no existir en un idioma.
- Las pantallas están en `src/views/`. Cada página tiene un solo archivo de ruta para todos los idiomas, `src/pages/[...<página>].astro`.
- Para una herramienta nueva: una entrada en `site.ts` y en el `pages.ts` de cada idioma, otra en `tools.ts`, su vista, su ruta y al menos una tarea.

## Herramientas y tareas

Pocas herramientas y muchas tareas. La gente busca lo que quiere hacer, no el nombre de un programa.

- Una función nueva es una **tarea** (una línea en `src/lib/tasks.ts` y su nombre y sus palabras en cada idioma) si trabaja con lo mismo que una herramienta que ya existe: un PDF, una foto, un video, un código. Con eso aparece en la portada, el menú, la búsqueda y `/todo/`.
- Es una **herramienta** nueva solo si trabaja con otro tipo de cosa o necesita otra pantalla.
- `families` dice en qué listas sale la tarea, tantas como haga falta; la primera es la principal. Las listas están en `src/lib/families.ts` (por tipo de archivo: PDF, Imagen, Video, Audio, Documentos, Excel; por acción: Comprimir, Convertir, Proteger) y se dibujan con `src/views/Family.astro`.
- Una tarea se repite en las listas, pero su página tiene una sola dirección, dentro de su familia principal: `/es/<familia>/<tarea>/`. Así Google no ve páginas iguales. Las rutas `/pdf/`, `/image/` y `/video/` son listas; los talleres son `pdf`, `image` y `video` en `site.ts`.
- El botón de volver de `ToolBar` lleva a la lista de donde vino la persona o, si llegó de fuera, a la principal.
- Una herramienta con `family` en `tools.ts` no sale suelta en la portada ni en el menú: la representa su familia.
- `start` va después de `#` en la dirección y deja la página lista: cada pantalla lo lee con `startWith` (`src/scripts/start.ts`).
- `files` dice con qué archivos sirve la tarea. Al soltar un archivo en la portada solo se ofrecen esas.
- El archivo viaja a la herramienta por IndexedDB (`src/lib/pass.ts`) y se borra al llegar. `takeFiles` ya lo recibe; una pantalla que no lo use debe llamar a `receive`.
- `top` pone la tarea entre los atajos de la portada. Que no pasen de diez.
- `tasks.test.ts` (inglés y español) e `i18n/search.test.ts` (los demás) prueban búsquedas reales: agrega una por cada tarea nueva.
- `src/lib/news.ts` es el registro de versiones; la primera debe coincidir con `package.json`.
- `public/_headers` y `_redirects` son para Cloudflare. `public/sw.js` retira el service worker de la web anterior.
- HEIC: `src/lib/image/open.ts` usa el lector del navegador y, si no puede, libheif (1.5 MB, solo al abrir una).
- `modulepreload.mjs` añade a cada página la lista de archivos que importa su script, para que se pidan a la vez. Lo que dibuja un script necesita su espacio reservado en CSS (reglas `:empty`), o la página salta al cargar.

## Gafetes y etiquetas

De una lista sale un PDF listo para imprimir: un gafete o una etiqueta por renglón. Páginas `/es/documentos/gafetes/` y `/es/documentos/etiquetas/`, con el mismo código (`views/Labels.astro`, `scripts/labels/`).

- La lista viene de Excel, CSV, pegada o escrita. `lib/lists/` lee los archivos y es copia de la rama `claude/listas`: los cambios van allá.
- `lib/labels/design.ts` guarda el diseño como datos. `{Columna}` pone el valor del renglón y `{###}` un número seguido. Al cambiar de lista, `follow` relaciona las columnas nuevas con las del diseño.
- `lib/labels/paint.ts` dibuja con un "lápiz" que tiene dos versiones, pantalla y PDF, así lo que se ve es lo que se imprime.
- El PDF lo escribe el motor de Chat (`lib/chat/pdf.ts` y `type.ts`), que ahora también acepta Unbounded y trazos. Los QR y los códigos de barras son trazos, no imágenes.
- `sheets.ts` tiene las medidas de las hojas Avery, los rollos y el corte libre. Una medida nueva debe pasar las pruebas de `labels.test.ts`.
- Antes de descargar se avisa si un texto no cabe, un código queda muy chico o falta una foto.
- La última lista y el diseño se quedan en este navegador. Las fotos no: hay que volver a elegirlas.

Falta: impresora real, celulares reales, Safari y Firefox. El código de barras es solo Code 128 (no EAN-13).

## Páginas para buscadores, guías y siguiente paso

- `src/lib/landings.ts` da página propia a las tareas que la gente busca por su nombre. Google no toma en cuenta lo que va después de `#`. La página recibe el archivo (`Give.astro`, `scripts/give.ts`) y abre la herramienta lista; la herramienta sigue en un solo lugar.
- `hrefOf(task, lang)` da esa página o, si no hay, la herramienta. Úsala en las listas que se escriben al compilar; `linkOf` va directo a la herramienta y es lo que usan la búsqueda y todo lo que ya lleva un archivo (`data-to`), porque solo la herramienta puede recibirlo. No importes `landings.ts` en un script: son 40 KB de texto.
- Las guías son Markdown en `src/guides/<idioma>/`. El mismo nombre de archivo es la misma guía en todos los idiomas. Puede existir solo en español; si está en inglés, debe estar en los demás. Los nombres de botones que citan deben coincidir con la pantalla: revisa las guías al cambiar uno.
- Una guía responde una pregunta ("cómo…") y una página de tarea hace la tarea: no escribas las dos para la misma búsqueda. Solo guías de funciones estables y con datos comprobados.
- El sitemap, `llms.txt` y los datos estructurados salen solos de estas listas. No se usan `FAQPage` ni `HowTo`: Google ya no los muestra.
- Al descargar, `saveFile` avisa con el evento `holi-saved` y `scripts/next.ts` ofrece seguir en otra herramienta con ese archivo. `AFTER`, en `tasks.ts`, dice qué ofrecer. Si guardas un ZIP, pasa sus archivos como tercer dato.

## Video

- `/video/` recorta, comprime y convierte video y audio con Mediabunny (WebCodecs): usa los codificadores del navegador. AAC y MP3 traen los suyos en WASM y solo se descargan si hacen falta.
- `src/lib/video/plan.ts` decide tamaño, cuadros y bits sin tocar un cuadro; `convert.ts` hace el trabajo dentro de `video.worker.ts`. Cancelar es terminar el worker.
- Con peso máximo se codifica, se mide y, si se pasó, se repite con menos bits (hasta tres vueltas). Si el original ya cumple, se copia.
- «Igual» copia las pistas sin recodificar. En MP4 y MOV el corte es exacto al reproducir, pero el archivo conserva desde el cuadro clave anterior.
- `src/scripts/video/timeline.ts` es la tira para recortar; no guarda estado.
- El GIF se escribe con gifenc y omite los píxeles que no cambian.
- Sin lector para AVI, WMV ni GIF de entrada.
- Separar voz y música: `stems.ts` lee el sonido a 44,100 Hz, `crates/wasm/wasm-stems` (Rust, RTen, 0.9 MB comprimido) hace las cuentas y dos `stem.worker.ts` corren a la vez las dos redes de Spleeter 2stems, en `public/models/` (19.7 MB cada una, pesos en 16 bits). Se descargan solo al usarlo. La música es la canción menos la voz, así que juntas dan el original. Si cambia un modelo, cambia el número de su nombre: se guardan un año en caché.
- `zip.ts` arma el ZIP con referencias a los archivos, sin copiarlos en memoria.

## Transcribir

- `/transcribe/` pasa audio y video a texto, lo deja corregir y lo entrega como TXT, SRT, VTT o MP4 con los subtítulos dibujados. Todo ocurre en workers; cancelar es terminar el worker.
- Varios archivos: cada uno es un `Item` en `scripts/voice/voice.ts` con su texto, su historial y su paso. Se escuchan de uno en uno, en fila; abrir (`media.worker.ts`), escuchar (`voice.worker.ts`) y crear el video van en workers distintos, así que se puede corregir uno mientras otro avanza. Transcribir otra vez conserva el texto anterior hasta terminar, y Deshacer lo recupera.
- Los formatos que el navegador no lee (AVI, WMV, WMA, AMR, AIFF, CAF, FLV, Apple Lossless) pasan por FFmpeg en WebAssembly (`convert.ts`, 12 MB, GPL, programa aparte), que solo se baja al abrir uno. Si la imagen es H.264, HEVC, VP9 o AV1 se conserva; si no, queda solo el sonido.
- Un motor es una entrada de `ENGINES` en `voice.worker.ts` que cumple `Engine` (`engine.ts`): recibe un tramo de voz de hasta 29 s y devuelve palabras con su hora. La pantalla y las descargas no saben cuál es.
- Hoy son dos: Rápida (Whisper base, 77 MB) y Precisa (Whisper small, 249 MB), en 8 bits y sobre el procesador. Medido con 25 frases de FLEURS es_419: se equivocan en 8.8 % y 4.4 % de las palabras.
- Candidato pendiente: Cohere Transcribe 2 Nano (`@vpalmisano/cohere-nano-web`, MIT, unos 216 a 244 MB). Necesita WebGPU y su calidad en español no está medida aquí. Parakeet v3 falló en 3.1 %, pero pesa unos 490 MB.
- `voicemodels.mjs` baja los modelos de npm al compilar, comprueba su SHA-256 y los parte en trozos de 20 MiB en `public/models/voice/` (fuera de git), porque Cloudflare Pages no acepta archivos de más de 25 MiB.
- El navegador los guarda en la caché `holi-voice` y solo se bajan al transcribir.
- Para usar varios núcleos la página pide COOP y COEP en `public/_headers`; sin ellos funciona con uno solo.
- Chrome decodifica Opus y AAC de corrido y olvida los huecos de una grabación pausada. `holes` (`sound.ts`) los busca en los paquetes del archivo y se rellenan con silencio, al escuchar y al exportar.
- Cada petición al worker lleva número y solo cuenta la respuesta de la última. Mientras se transcribe otra vez, el texto anterior se conserva en `before`.
- `sound.ts` corta en los silencios, `cues.ts` reparte las palabras en subtítulos y `caption.ts` los dibuja igual en la vista previa y en el MP4.

## Leer en voz alta

`/es/audio/leer-texto/` y `/audio/read-aloud/`. Texto, PDF, Word, ODT o TXT a voz, para escuchar o descargar en MP3, M4A o WAV. Todo en el equipo.

- Voz: Supertonic 3 con onnxruntime-web en un worker (`lib/speak/supertonic.ts`), 137 MB la primera vez. Se baja de Hugging Face al compilar (`voicemodels.mjs`, con `curl`, commit fijo y SHA-256). Ocho pasos: con cinco se oye peor.
- Licencia OpenRAIL-M: `LICENSE.txt` viaja con el modelo, sus límites de uso pasan a quien usa la herramienta y hay que decir que la voz es artificial. No quitar la nota ni el enlace del panel.
- El modelo pronuncia la z y la c de España. Para Latinoamérica `latin()` escribe con s lo que se pronuncia así; el texto en pantalla no cambia.
- El modelo lee mal cifras, fechas, dinero y abreviaturas: `spanish.ts` y `english.ts` las escriben con letras antes. `pieces.ts` corta en frases y guarda de dónde sale cada una, para marcarla en el texto.
- `scripts/speak/speak.ts` pide una frase a la vez: primero la que toca escuchar, luego las siguientes (45 s de ventaja) y, si se va a descargar, todas. Las frases hechas se conservan por voz, velocidad e idioma; por eso cambiar un ajuste sigue en la misma frase.
- PDF: `flow.ts` une renglones en párrafos y quita números de página y encabezados repetidos. No lee escaneos: manda a Scan.
- Las muestras de `public/voices/` salen del mismo modelo. Si cambia el modelo, hay que rehacerlas.
- El texto no se guarda; solo los ajustes, en `holi.speak`.

## ZIP

- `/compress/open/` abre ZIP, RAR (4 y 5), 7z, TAR, ISO y más; `/compress/zip/` crea ZIP y 7z. Todo ocurre en `src/lib/zip/zip.worker.ts`; cancelar es terminar el worker.
- El motor es 7-Zip 26.06 (`sevenzip-wasm`, 1.2 MB, solo se descarga al usarlo). Su licencia permite abrir RAR, no crearlos: no agregar "crear RAR".
- `engine.ts` corre 7-Zip sobre un sistema de archivos propio: lee los archivos elegidos por pedazos y escribe todo en una sola cinta. Hasta 48 MB la cinta está en memoria; si no, en el disco privado del navegador (OPFS, carpeta `holi-zip`). Cada archivo que sale es un recorte de la cinta, sin copias.
- `ask.ts` mantiene un candado por pestaña (`navigator.locks`) y borra lo que dejaron las pestañas cerradas.
- `plan.ts` tiene las decisiones sin navegador: leer el listado, juntar partes, nombres seguros y por qué falló. `zip.test.ts` corre el motor real con archivos de WinRAR, 7-Zip y tar (`fixtures.ts`).
- Lo que sale se empareja con el listado por su orden, porque 7-Zip cambia nombres repetidos o peligrosos.
- Un ZIP normal sin contraseña ni partes no usa 7-Zip: lo arma `lib/video/zip.ts` con el compresor del navegador, varias veces más rápido. Fotos y videos se guardan sin volver a comprimir.
- Al extraer a una carpeta nunca se escribe encima de algo que ya existe. Eso solo está en Chrome y Edge de escritorio; en los demás se descarga un ZIP.
- Un PDF se abre siempre con tipo PDF y el HTML solo se muestra como texto: nada de lo que trae un archivo corre como parte del sitio.
- Límites: crear en 7z con «Máxima» pide mucha memoria; las carpetas vacías no se incluyen al crear.

## QR editables y páginas

- Solo aparecen si `PUBLIC_QR_API` y `PUBLIC_QR_LINKS` están puestas al compilar (`LIVE` en `src/lib/site.ts`). Un código fijo sigue sin usar el servidor.
- `src/lib/qr/live.ts` habla con el servidor y guarda la clave en este navegador. `src/scripts/qr/key.ts` la muestra, la copia, la pasa a otro equipo y la cambia.
- `/qr/paginas/` edita páginas de enlaces, menús y contactos; la vista previa usa el mismo HTML que publica el servidor (`packages/qr-live`).
- El servidor, cómo correrlo y cómo publicarlo: `../qr-links/about.md`.
- `PUBLIC_QR_ACCOUNT=preview` enseña cómo se verá entrar con Google (`src/scripts/qr/account.ts`). No conecta nada y es solo para versiones de prueba.

## Agentes

- Solo aparece si `PUBLIC_AGENTS` está puesta al compilar, junto con las dos de QR editables. El servidor es `../agents`.
- `/agents/` explica cómo conectar un asistente. `/connect/` es la pantalla donde se da permiso: usa la clave de este navegador y el asistente nunca la ve. No va en el sitemap.
- `/tools.json` sale de `tasks.ts` y lo lee el servidor de agentes, así que una tarea nueva les llega sola. `/.well-known/ai-catalog.json` anuncia el servidor.
- `/qr/#url=https://…` y `/qr/#text=…` abren el creador con el contenido puesto.

## Holi Drop

Salas temporales para chatear y pasar archivos por conexiones directas (WebRTC), de hasta 8 equipos. Solo se entra con invitación: no hay directorio de salas.

- Entrar pide código y contraseña. El código llega al servidor; la contraseña no. Antes de intercambiar direcciones, cada par demuestra que la conoce con SPAKE2 y acuerda las claves que cifran la presentación (`crates/core/holi-room`). A los 10 intentos fallidos en 10 minutos se deja de responder.
- El enlace y el QR llevan ambos en el fragmento, que no se envía al servidor. Al entrar se quita de la barra de direcciones.
- `src/lib/drop/net.ts` conecta, `session.ts` pasa mensajes y archivos y los reanuda, `src/scripts/drop/view.ts` dibuja la sala. Ningún archivo se envía sin que alguien lo pida; las fotos de hasta 10 MB se piden solas.
- Un archivo vive en el equipo de quien lo comparte: si sale o recarga, deja de estar disponible. Lo recibido se escribe en el disco privado del navegador y se borra al día siguiente.
- `web/apps/drop-relay` es el servidor, en Rust sobre Cloudflare. Sabe el código, cuántos equipos hay, sus direcciones IP y la hora. No ve nombres, mensajes ni archivos.
- Quienes están en una sala pueden conocer la dirección IP de los demás, como en toda conexión directa. "Ocultar mi IP" se elige antes de entrar: solo usa TURN y quita la dirección propia de lo que se envía (`ice.ts`). Si no hay TURN, no deja entrar.
- La opción solo aparece si se compila con `PUBLIC_DROP_TURN=on`. En holi.tools no está: falta un tope real de GB. Sin TURN, dos equipos sin camino directo no se conectan.
- TURN también rescata a quienes no logran conexión directa. Cuesta 0.05 USD por GB después de 1,000 GB al mes. `TURN_PER_DAY` limita cuántas credenciales se dan al día, no los GB.
- La pantalla (`screen.ts`) viaja en una conexión aparte por espectador y solo si la pide. Los navegadores de celular pueden verla, no compartirla.
- Las notas (`note.ts`) usan Yjs, que une lo que varios escriben a la vez. Se carga al abrirlas. Viven en los equipos de la sala y se pierden cuando todos se van.
- Al sacar a alguien cambia la contraseña. No se borra lo que esa persona ya había descargado.
- `PUBLIC_DROP_RELAY` indica la dirección del servidor (`wss://…`) al compilar. `relay-headers.mjs` la añade, junto con `PUBLIC_QR_API`, a `connect-src` en `_headers`. El servidor debe tener el sitio en `ORIGINS`.
- El servidor cuenta a cuántos se ha sacado. Quien no recibió la contraseña nueva se entera por esa cuenta y no deja entrar a nadie con la vieja.

Falta: Safari, Firefox, celulares reales, redes distintas y desplegar el servidor en `holi.tools`.
