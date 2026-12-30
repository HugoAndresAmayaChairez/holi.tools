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
- `modulepreload.mjs` añade a cada página la lista de archivos que importa su script, para que se pidan a la vez. Lo que dibuja un script necesita su espacio reservado en CSS (reglas `:empty`), o la página salta al cargar.

## QR editables y páginas

- Solo aparecen si `PUBLIC_QR_API` y `PUBLIC_QR_LINKS` están puestas al compilar (`LIVE` en `src/lib/site.ts`). Un código fijo sigue sin usar el servidor.
- `src/lib/qr/live.ts` habla con el servidor y guarda la clave en este navegador. `src/scripts/qr/key.ts` la muestra, la copia, la pasa a otro equipo y la cambia.
- `/qr/paginas/` edita páginas de enlaces, menús y contactos; la vista previa usa el mismo HTML que publica el servidor (`packages/qr-live`).
- El servidor, cómo correrlo y cómo publicarlo: `../qr-links/about.md`.
- `PUBLIC_QR_ACCOUNT=preview` enseña cómo se verá entrar con Google (`src/scripts/qr/account.ts`). No conecta nada y es solo para versiones de prueba.
