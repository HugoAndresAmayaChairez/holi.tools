# holi-suite

La web nueva de holi.tools, en un solo origen: portada y Holi QR (crear, mis códigos, lote y leer). Etapa 1, sin publicar.

- Todo corre en el navegador. Los códigos guardados viven en IndexedDB (`holi-qr`) y se respaldan en un JSON.
- `src/lib/qr/scene.ts` describe el dibujo una sola vez. La vista previa, los cinco formatos y la revisión salen de ahí.
- El trazo de los códigos y del texto lo hace `crates/wasm/wasm-qr-paths`; la lectura, `wasm-qr-reader`, que solo se descarga al usarla.
- El PDF es vectorial y se escribe en `src/lib/qr/pdf.ts`.

Falta antes de publicar: traducciones, privacidad, sitemap, robots y registro de cambios. Las páginas llevan `noindex`.

## Image y Metadata

- `/image/` comprime en varios workers: MozJPEG, WebP y AVIF (`@jsquash/*`) y PNG con `crates/wasm/wasm-png`. Las decisiones sin píxeles están en `src/lib/image/plan.ts`.
- `/metadata/` lee y limpia sin recomprimir: JPG, PNG, WebP, HEIC, AVIF, MP4, MOV, PDF, Office, OpenDocument y MP3. Cada copia limpia se vuelve a leer antes de ofrecerla.
- Las herramientas que trabajan con una lista de archivos comparten `src/styles/files.css` y `src/scripts/files.ts`.

## Holi Drop

Pasa archivos, textos y enlaces entre equipos por una conexión directa (WebRTC).

- El código va en el fragmento del enlace, que no se envía a ningún servidor. De él salen el nombre de la sala y la clave que cifra la presentación (`src/lib/drop/connect.ts`).
- `src/lib/drop/session.ts` envía, confirma y reanuda. Un archivo cortado sigue desde el último byte guardado, aunque quien recibe recargue la página. Si recarga quien envía, hay que elegir el archivo otra vez.
- Lo recibido se escribe en el disco privado del navegador y se borra al día siguiente. Sin ese disco se usa la memoria, con tope de 1 GB.
- `PUBLIC_DROP_RELAY` indica el servidor propio (`web/apps/drop-relay`). Sin él, o si en 8 segundos no aparece nadie, se usan servidores públicos de Nostr.
- Recorrido de los datos: archivo, navegador, conexión cifrada, navegador del otro equipo. El servidor que presenta a los equipos ve sus direcciones IP y la hora. Con TURN, el contenido pasa cifrado por Cloudflare.

Falta: probar con servidores públicos, Safari, Firefox y celulares reales, y desplegar el servidor.
