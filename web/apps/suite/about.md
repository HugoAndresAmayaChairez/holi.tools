# holi-suite

La web nueva de holi.tools, en un solo origen: portada y Holi QR (crear, mis códigos, lote y leer). Etapa 1, sin publicar.

- Todo corre en el navegador. Los códigos guardados viven en IndexedDB (`holi-qr`) y se respaldan en un JSON.
- `src/lib/qr/scene.ts` describe el dibujo una sola vez. La vista previa, los cinco formatos y la revisión salen de ahí.
- El trazo de los códigos y del texto lo hace `crates/wasm/wasm-qr-paths`; la lectura, `wasm-qr-reader`, que solo se descarga al usarla.
- El PDF es vectorial y se escribe en `src/lib/qr/pdf.ts`.


## Image y Metadata

- `/image/` comprime en varios workers: MozJPEG, WebP y AVIF (`@jsquash/*`) y PNG con `crates/wasm/wasm-png`. Las decisiones sin píxeles están en `src/lib/image/plan.ts`.
- `/metadata/` lee y limpia sin recomprimir: JPG, PNG, WebP, HEIC, AVIF, MP4, MOV, PDF, Office, OpenDocument y MP3. Cada copia limpia se vuelve a leer antes de ofrecerla.
- Las herramientas que trabajan con una lista de archivos comparten `src/styles/files.css` y `src/scripts/files.ts`.

## Scan

- `/scan/` convierte fotos de hojas en PDF o JPG. Flujo: foto o cámara → memoria → descarga. Nada se guarda ni se envía; solo los ajustes quedan en `localStorage` (`holi.scan`).
- `src/lib/scan/detect.ts` busca la hoja en una copia de 360 px: bordes, líneas y el mejor cuadrilátero, ajustado al final a menos de un píxel. Si no está seguro devuelve `null` y la pantalla pide revisar las esquinas.
- `geometry.ts` deduce la proporción real de la hoja por la perspectiva; cerca de carta o A4 usa la medida exacta. `warp.ts` endereza y `clean.ts` quita sombras.
- `scan.worker.ts` hace todo el trabajo con píxeles, una hoja a la vez. La cámara usa otro worker para el contorno en vivo.
- `pdf.ts` guarda JPEG o un bit por píxel (Tinta) y, si se pide, el texto invisible encima.
- `read.ts` usa Tesseract. El lector y los idiomas salen de este mismo sitio (`/ocr/` se copia de npm al compilar) y se descargan solo al pedir texto: unos 4 MB.
- Los textos están en `src/lib/i18n/scan.ts`.

## Idiomas y páginas

- `src/lib/i18n/en.ts` es el catálogo: el texto en español es la clave. En scripts y workers se usa `t("…")`; en páginas, `say(lang)`. TypeScript avisa si falta una traducción. Un worker recibe el idioma en su `name`.
- `src/lib/site.ts` lista cada página con su dirección, título y descripción por idioma. De ahí salen menús, canonical, hreflang, sitemap y `llms.txt`. Inglés en `/`, español en `/es/`.
- Las pantallas están en `src/views/` y las rutas de `src/pages/` solo eligen idioma.
- Para una herramienta nueva: una entrada en `site.ts`, otra en `tools.ts`, su vista y sus dos rutas.
- `src/lib/news.ts` es el registro de versiones; la primera debe coincidir con `package.json`.
- `public/_headers` y `_redirects` son para Cloudflare. `public/sw.js` retira el service worker de la web anterior.
- HEIC: `src/lib/image/open.ts` usa el lector del navegador y, si no puede, libheif (1.5 MB, solo al abrir una).
