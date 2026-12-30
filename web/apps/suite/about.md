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
- Herramientas sobre la foto (`src/scripts/image/image.ts`): recortar con medidas para redes, tapar, fondo y marca de agua. Orden al exportar: recorte sin fondo, zonas tapadas, marca.
- Fondo y caras: `vision.worker.ts` corre los modelos de `public/models/` con `crates/wasm/wasm-vision` (RTen, 0.9 MB comprimido). MODNet para personas (6.8 MB), IS-Net para objetos (45.6 MB en dos partes, porque Cloudflare Pages no acepta más de 25 MiB por archivo) y YuNet para caras (0.2 MB). Se descargan solo al usarlos. Si cambia un modelo, cambia el número de su nombre: se guardan un año en caché.
- `matte.ts` lleva la máscara al tamaño real y quita el color del fondo viejo de los bordes.
- `/image/id-photo/` hace fotos para documentos. Medidas y geometría en `documents.ts`; al agregar un país, usa solo medidas que publique su autoridad y marca `strict` si no acepta cambios digitales.

## Idiomas y páginas

- `src/lib/i18n/en.ts` es el catálogo: el texto en español es la clave. En scripts y workers se usa `t("…")`; en páginas, `say(lang)`. TypeScript avisa si falta una traducción. Un worker recibe el idioma en su `name`.
- `src/lib/site.ts` lista cada página con su dirección, título y descripción por idioma. De ahí salen menús, canonical, hreflang, sitemap y `llms.txt`. Inglés en `/`, español en `/es/`.
- Las pantallas están en `src/views/` y las rutas de `src/pages/` solo eligen idioma.
- Para una herramienta nueva: una entrada en `site.ts`, otra en `tools.ts`, su vista y sus dos rutas.
- `src/lib/news.ts` es el registro de versiones; la primera debe coincidir con `package.json`.
- `public/_headers` y `_redirects` son para Cloudflare. `public/sw.js` retira el service worker de la web anterior.
- HEIC: `src/lib/image/open.ts` usa el lector del navegador y, si no puede, libheif (1.5 MB, solo al abrir una).
