# Idiomas

Inglés (`/`), español (`/es/`), portugués de Brasil (`/pt/`), francés (`/fr/`), alemán (`/de/`) e italiano (`/it/`). Este documento dice cómo agregar una herramienta en todos, cómo agregar otro idioma y qué palabras usa la gente en cada uno.

La regla de siempre: **solo se publica lo que está traducido completo.** Nada sale a medias ni con un texto en otro idioma: si falta uno, no compila.

## Dónde está cada cosa

- `langs.ts`: la lista de idiomas, con su papel, su país y cómo escribe fechas y números. De ahí salen menús, rutas, `hreflang`, sitemap y `llms.txt`.
- Los textos se escriben en español dentro del código, con `t("…")`, y ese texto es la clave. El inglés está en `en.ts` y los archivos que une. Los demás tienen una carpeta cada uno:

| Archivo | Qué lleva |
| --- | --- |
| `words.ts` | Todos los textos de las pantallas |
| `pages.ts` | Dirección, título y descripción de cada página |
| `landings.ts` | Las páginas de una sola tarea |
| `search.ts` | Con qué palabras se busca cada tarea en la portada |
| `tools.ts` | Nombre de las herramientas que cambian de nombre |
| `news.ts` | Novedades, desde que existe el idioma |
| `privacy.ts` | La página de privacidad |

- Las guías están en `src/guides/<idioma>/`. El mismo nombre de archivo es la misma guía en todos.
- Páginas, tareas y guías en inglés y español siguen en `site.ts`, `landings.ts` y `tasks.ts`, como antes.
- El navegador solo descarga su idioma, en `/words/<idioma>.<huella>.js` (`carry.ts`).

## Agregar una herramienta en todos los idiomas

1. Escribe la pantalla en español con `t("…")` y agrega el inglés en `en.ts`. TypeScript marca, idioma por idioma, cada texto que falta en `words.ts`.
2. La página: su entrada en `PAGES` (`site.ts`, inglés y español) y en el `pages.ts` de cada idioma. Un solo archivo de ruta sirve a todos: `src/pages/[...<página>].astro`, con el nombre que tiene en `PAGES`. Copia uno que ya exista.
3. La tarea: una línea en `tasks.ts`, su nombre en cada idioma y sus palabras en cada `search.ts`, sin acentos. Agrega una búsqueda real por idioma en `search.test.ts`.
4. Si la gente la busca por su nombre, su página de tarea en `landings.ts` y en el de cada idioma.
5. Si le toca guía, una por idioma. Escríbela de nuevo con los términos de ese idioma (abajo), no la traduzcas palabra por palabra. Los nombres de botones deben ser los de la pantalla en ese idioma.
6. Una línea en las novedades de cada idioma, y en `privacy.ts` si guarda, descarga o envía algo nuevo.

Cuidados al programarla:

- Nunca escribas `lang === "es" ? … : …` para elegir un texto. Con seis idiomas, el segundo caso es inglés para todos. Usa `t`, o los datos de `HERE` (`paper`, `country`, `locale`).
- Fechas, números y nombres de países salen de `Intl` con `LOCALE`.
- Un worker que escribe textos se inicia con `speaker(…)`; si no, contesta en español.
- El alemán y el francés ocupan más. Un selector con varias opciones largas debe ser una lista (`<select>`), y un botón necesita una palabra corta: "Verwenden", no "Unterschrift verwenden".
- `{0}` y `{1}` son valores. Pueden cambiar de orden, pero deben estar todos.
- La misma clave puede salir en dos lugares con sentido distinto. Búscala antes de traducirla.

**Si la herramienta es de un solo país o todavía no sirve en un idioma,** no pongas su página en el `pages.ts` de ese idioma: desaparecen su ruta, sus tareas y sus enlaces. Antes de enlazarla desde otra pantalla pregunta con `has(página, idioma)`. Hoy faltan así, en los cuatro idiomas nuevos: facturas CFDI y estados de cuenta (son de México), cotización, recibo y nota de venta (las cantidades en letra solo existen en español e inglés) y leer en voz alta (las cifras y abreviaturas solo se saben leer en español e inglés).

## Agregar un idioma

1. Una línea en `langs.ts`: el identificador en `Lang` y sus datos en `LANGS`.
2. Copia una carpeta (`pt/`, por ejemplo), tradúcela y súmala en `packs.ts`. TypeScript pide todo lo que falte, también fuera de la carpeta: títulos y meses del currículum, ejemplos, avisos de los QR editables (`packages/qr-live/src/render.ts`, `../qr-links/src/visit.ts`).
3. Lo que TypeScript no puede pedir:
   - Teléfonos, identificaciones y cuentas de sus países: `OWN` en `lib/pdf/text.ts` y `COUNTRIES` en `lib/lists/fix.ts`.
   - Nombres de meses y de columnas en `lib/lists/kind.ts`.
   - Los avisos de WhatsApp en `lib/chat/parse.ts` ("omitido", "eliminaste este mensaje"), de una exportación real.
   - Fotos para documentos: el país en `lib/image/documents.ts`, solo con medidas de su autoridad.
   - El lector de texto: su paquete de Tesseract en `package.json` y el nombre en `reader`.
   - Las líneas de Transcribir en `public/_headers`; sin ellas va más lento.
   - `public/og/<idioma>.png`, de 1200 por 630.
   - Si usa otro alfabeto o se escribe de derecha a izquierda: las letras de `public/fonts/` son solo latinas, y las pantallas no se han probado en ese sentido.
4. Las guías, en `src/guides/<idioma>/`.
5. Busca primero cómo pide la gente cada cosa y anótalo abajo.
6. Pide que lo lea alguien que hable el idioma. **Los cuatro idiomas nuevos los escribió Claude y falta esa revisión.**

### Revisar

- `npx vitest run src/lib/i18n src/lib/learn.test.ts src/lib/families.test.ts`: valores completos, direcciones, títulos de hasta 60 letras y descripciones de hasta 160, guías, meses, `_headers` y búsquedas reales.
- `npx astro check` y compilar.
- Abrir todas las páginas del idioma en 390 y 1280 px. Buscar textos que se salgan de su botón, también cuando el botón no corta lo que sobra.

## Cómo se habla en cada idioma

Frases cortas, sin promesas que la herramienta no cumple. Se trata de tú donde es natural.

| | Trato | Comillas | Detalles |
| --- | --- | --- | --- |
| Portugués | você | “ ” | De Brasil: arquivo, celular, tela, baixar. No "ficheiro" ni "ecrã". |
| Francés | vous | « » | Espacio que no se corta antes de `: ; ? !` y dentro de « ». |
| Alemán | du | „ “ | Sustantivos con mayúscula. Preferir palabras cortas en botones. |
| Italiano | tu | « » | Se queda en inglés lo que ahí se dice en inglés: file, password, link. |

## Qué escribe la gente en Google

Sacado el 31 de diciembre de 2026 de los títulos de las herramientas y guías que salen primero en cada idioma. No son volúmenes de búsqueda: no tuvimos acceso a esos datos. Van en títulos, `search.ts` y guías.

| Tarea | Portugués | Francés | Alemán | Italiano |
| --- | --- | --- | --- | --- |
| Unir PDF | juntar PDF | fusionner PDF | PDF zusammenfügen | unire PDF |
| Comprimir PDF | comprimir PDF, diminuir tamanho | compresser PDF, réduire la taille | PDF verkleinern, komprimieren | comprimere PDF, ridurre |
| Firmar PDF | assinar PDF | signer un PDF | PDF unterschreiben | firmare PDF |
| Tachar datos | tarjar, ocultar dados | caviarder, masquer | schwärzen | oscurare |
| Quitar fondo | remover fundo, tirar fundo | enlever le fond, détourer | Hintergrund entfernen, freistellen | togliere lo sfondo, scontornare |
| Foto de documento | foto 3x4 | photo d'identité | Passbild | fototessera |
| Video para WhatsApp | comprimir vídeo para WhatsApp | compresser une vidéo pour WhatsApp | Video für WhatsApp verkleinern | comprimere video, inviare video lunghi |
| Audio a texto | transcrever áudio | transcrire audio en texte | Audio in Text umwandeln, transkribieren | trascrivere, sbobinare |
| Subtítulos | legendas | sous-titres | Untertitel | sottotitoli |
| Escanear | digitalizar com o celular | scanner un document avec son téléphone | mit dem Handy scannen | scansionare con il cellulare |
| Abrir RAR | abrir RAR, extrair | ouvrir RAR, extraire | RAR entpacken, öffnen | aprire RAR, estrarre |
| Quitar repetidos | remover duplicados | supprimer les doublons | Duplikate entfernen | rimuovere duplicati |
| BUSCARV | PROCV | RECHERCHEV | SVERWEIS | CERCA.VERT |
| Currículum | currículo | CV | Lebenslauf | curriculum, CV |
| Gratis | grátis, sem cadastro | gratuit, sans inscription | kostenlos, ohne Anmeldung | gratis, senza registrazione |
