# holi-qr-links

El servidor de los códigos editables y las páginas de Holi QR: un Worker de Cloudflare con una base D1. En holi.tools los enlaces son `q.holi.tools` y el editor llama a `qr-api.holi.tools`.

- `src/visit.ts` atiende el enlace corto: `/ID` redirige o muestra la página, `/ID+` dice a dónde lleva y permite reportarlo, `/ID.vcf` descarga el contacto.
- `src/api.ts` es lo que usa el editor. No hay cuentas ni cookies: la clave viaja en `Authorization` y solo se guarda su huella SHA-256. Quien pierde la clave no puede recuperarla. La huella de una clave cambiada o unida a otra queda en `retired` y no vuelve a servir.
- `Agents` (`src/index.ts`) es la misma API para el servidor de agentes (`../agents`). Solo se llega con un service binding de esta cuenta, y sus límites cuentan por clave.
- `packages/qr-live` tiene lo que comparten el editor y el servidor: direcciones, claves, páginas y su HTML.
- Las visitas son sumas por día, país y tipo de aparato. No se guardan IP ni registros de peticiones.
- Un cambio escribe solo las columnas que trae, para no pisar otro hecho a la vez.
- Una dirección nunca se reutiliza: eliminar borra el contenido, las fechas y la zona horaria, y deja la dirección y los reportes que tenga. `XXXXXXX` es la muestra y no se entrega.
- El dominio de cada destino (nunca la dirección completa) se consulta en el DNS de Cloudflare que bloquea sitios peligrosos. Si no responde, se deja pasar.

## En tu equipo

1. `pnpm dev` aquí (puerto 8788, base local).
2. En `apps/suite`, copia `.env.example` a `.env` y usa `pnpm build && pnpm preview` (puerto 4321, el que admite `ORIGINS`).

Sin `PUBLIC_QR_API` y `PUBLIC_QR_LINKS`, la suite no muestra nada de esto: ni Editable, ni Páginas, ni su texto de privacidad.

## Publicar

1. Elegir el dominio corto. Queda impreso, así que `LINK_ORIGIN` no puede cambiar nunca y el dominio debe renovarse solo.
2. Contratar Workers Paid. En el plan gratis, al pasar el límite diario de D1 las consultas fallan y los códigos impresos dejarían de abrir.
3. Crear la base `holi-qr`, poner su `database_id` y aplicar `migrations/` con `--remote`.
4. Poner `LINK_ORIGIN`, `API_ORIGIN` (otro dominio, `qr-api.holi.tools`) y `ORIGINS`, y asignar las dos rutas al Worker.
5. En la suite: las dos variables `PUBLIC_QR_*` al compilar, que también añaden el servidor a `connect-src`, y versión nueva en `package.json` y `src/lib/news.ts`.
6. Probar con un código real en un iPhone y un Android antes de anunciarlo.

## Reportes

```sql
SELECT link, why, created FROM reports ORDER BY id DESC LIMIT 50;
UPDATE links SET state = 'blocked' WHERE id = 'ABCDEFG';
```
