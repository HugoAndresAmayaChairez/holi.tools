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

## Holi PDF

- `/pdf/` es un solo taller con seis entradas (organizar, fotos, dividir, comprimir, firmar, contraseña). Cambiar de sección conserva los archivos abiertos, y todo se puede combinar en una descarga.
- Motor: `crates/core/holi-pdf` (Rust, sobre `lopdf`), sin navegador ni interfaz, con `crates/wasm/wasm-pdf` como puente. PDF.js solo dibuja las páginas en pantalla; nunca escribe el resultado.
- `src/lib/pdf/plan.ts` tiene las decisiones sin píxeles ni navegador, y sus pruebas. `pdf.worker.ts` hace el trabajo y `engine.ts` es la puerta.
- Para terminar en PDF desde otra herramienta: `photosToPdf(fotos, papel, avance)` de `src/lib/pdf/engine.ts`. Un JPG entra sin recomprimir, derecho y sin su ubicación.
- Comprimir solo toca imágenes: el texto queda como texto. "Peso máximo" busca la mejor calidad que quepa.
- "Banco a Excel" pasa estados de cuenta a XLSX o CSV. `src/lib/pdf/bank.ts` recibe palabras con su lugar en la página, busca los nombres de las columnas y sigue el saldo renglón por renglón; solo dice que cuadra si los saldos impresos lo prueban de principio a fin; si deja fuera una cantidad o mueve una de columna sin totales que lo confirmen, avisa. `sheet.ts` escribe el Excel. Probado con ejemplos inventados de cinco bancos y con estados públicos reales de BBVA (2), Banorte y Banamex, que cuadran al centavo. De Santander solo hubo uno real sin movimientos, y de HSBC solo un escaneo: falta probarlos con originales. No lee escaneos ni tarjetas de crédito. El repositorio es público: ahí no van estados de cuenta reales.
- Límites: al quitar o mezclar páginas se pierde el etiquetado de accesibilidad; una firma electrónica certificada deja de valer y la pantalla lo avisa.
- Las letras de firma se cargan con `FontFace`, no con CSS: Astro borra el CSS de un `import()` y luego da 404.
- `cargo run -p holi-pdf --example arrange -- salida.pdf entradas…` une archivos sin navegador, útil para comparar.

## Idiomas y páginas

- `src/lib/i18n/en.ts` es el catálogo: el texto en español es la clave. En scripts y workers se usa `t("…")`; en páginas, `say(lang)`. TypeScript avisa si falta una traducción. Un worker recibe el idioma en su `name`.
- `src/lib/site.ts` lista cada página con su dirección, título y descripción por idioma. De ahí salen menús, canonical, hreflang, sitemap y `llms.txt`. Inglés en `/`, español en `/es/`.
- Las pantallas están en `src/views/` y las rutas de `src/pages/` solo eligen idioma.
- Para una herramienta nueva: una entrada en `site.ts`, otra en `tools.ts`, su vista y sus dos rutas.
- `src/lib/news.ts` es el registro de versiones; la primera debe coincidir con `package.json`.
- `public/_headers` y `_redirects` son para Cloudflare. `public/sw.js` retira el service worker de la web anterior.
- HEIC: `src/lib/image/open.ts` usa el lector del navegador y, si no puede, libheif (1.5 MB, solo al abrir una).
