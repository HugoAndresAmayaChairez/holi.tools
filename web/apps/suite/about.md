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

## Holi Drop

Salas temporales para chatear y pasar archivos por conexiones directas (WebRTC), de hasta 8 equipos. Solo se entra con invitación: no hay directorio de salas.

- Entrar pide código y contraseña. El código llega al servidor; la contraseña no. Antes de intercambiar direcciones, cada par demuestra que la conoce con SPAKE2 y acuerda las claves que cifran la presentación (`crates/core/holi-room`). A los 10 intentos fallidos en 10 minutos se deja de responder.
- El enlace y el QR llevan ambos en el fragmento, que no se envía al servidor. Al entrar se quita de la barra de direcciones.
- `src/lib/drop/net.ts` conecta, `session.ts` pasa mensajes y archivos y los reanuda, `src/scripts/drop/view.ts` dibuja la sala. Ningún archivo se envía sin que alguien lo pida; las fotos de hasta 10 MB se piden solas.
- Un archivo vive en el equipo de quien lo comparte: si sale o recarga, deja de estar disponible. Lo recibido se escribe en el disco privado del navegador y se borra al día siguiente.
- `web/apps/drop-relay` es el servidor, en Rust sobre Cloudflare. Sabe el código, cuántos equipos hay, sus direcciones IP y la hora. No ve nombres, mensajes ni archivos.
- Quienes están en una sala pueden conocer la dirección IP de los demás, como en toda conexión directa. "Ocultar mi IP" se elige antes de entrar: solo usa TURN y quita la dirección propia de lo que se envía (`ice.ts`). Si no hay TURN, no deja entrar.
- TURN también rescata a quienes no logran conexión directa. Cuesta 0.05 USD por GB después de 1,000 GB al mes. `TURN_PER_DAY` limita cuántas credenciales se dan al día, no los GB.
- La pantalla (`screen.ts`) viaja en una conexión aparte por espectador y solo si la pide. Los navegadores de celular pueden verla, no compartirla.
- Las notas (`note.ts`) usan Yjs, que une lo que varios escriben a la vez. Se carga al abrirlas. Viven en los equipos de la sala y se pierden cuando todos se van.
- Al sacar a alguien cambia la contraseña. No se borra lo que esa persona ya había descargado.
- `PUBLIC_DROP_RELAY` indica la dirección del servidor (`wss://…`) al compilar. `relay-headers.mjs` la añade a `connect-src` en `_headers`. El servidor debe tener el sitio en `ORIGINS`.
- El servidor cuenta a cuántos se ha sacado. Quien no recibió la contraseña nueva se entera por esa cuenta y no deja entrar a nadie con la vieja.

Falta: Safari, Firefox, celulares reales, redes distintas y desplegar el servidor en `holi.tools`.
