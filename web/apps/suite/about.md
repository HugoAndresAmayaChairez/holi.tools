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

## Idiomas y páginas

- `src/lib/i18n/en.ts` es el catálogo: el texto en español es la clave. En scripts y workers se usa `t("…")`; en páginas, `say(lang)`. TypeScript avisa si falta una traducción. Un worker recibe el idioma en su `name`.
- `src/lib/site.ts` lista cada página con su dirección, título y descripción por idioma. De ahí salen menús, canonical, hreflang, sitemap y `llms.txt`. Inglés en `/`, español en `/es/`.
- Las pantallas están en `src/views/` y las rutas de `src/pages/` solo eligen idioma.
- Para una herramienta nueva: una entrada en `site.ts`, otra en `tools.ts`, su vista y sus dos rutas.
- `src/lib/news.ts` es el registro de versiones; la primera debe coincidir con `package.json`.
- `public/_headers` y `_redirects` son para Cloudflare. `public/sw.js` retira el service worker de la web anterior.
- HEIC: `src/lib/image/open.ts` usa el lector del navegador y, si no puede, libheif (1.5 MB, solo al abrir una).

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
