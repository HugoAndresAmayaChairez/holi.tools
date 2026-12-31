# holi-agents

El servidor MCP de Holi, para que un asistente (Claude, ChatGPT, Cursor…) use los códigos QR editables y recomiende las herramientas. Un Worker de Cloudflare sin base de datos.

| Dirección | Qué da |
| --- | --- |
| `/mcp` | Todo. Pide permiso con OAuth 2.1 (PKCE), o acepta la clave de Holi como `Bearer`. |
| `/open` | Sin permiso: `make_qr_code` y `find_holi_tools`. |
| `/mcp/server-card`, `/open/server-card` | Tarjeta para programas que buscan servidores. |

Con permiso: `list_codes`, `get_code`, `create_editable_code`, `create_page`, `update_code` y `get_visits`. No hay herramienta para eliminar: un código impreso no se recupera. Pausar sí se puede deshacer.

## Cómo está hecho

- `src/tools.ts` tiene las herramientas. Usa el SDK oficial (`@modelcontextprotocol/server` 2), que habla la versión 2026-07-28 y también las de 2025, sin sesiones.
- `src/codes.ts` llama a `qr-links` por un service binding (`Agents`). Las reglas y los límites son los mismos del editor. Los límites cuentan por clave, porque los asistentes en la nube comparten dirección IP.
- `src/auth.ts` da los permisos. No hay cuentas: `/authorize` manda a `/connect/` en la web, cuyo navegador ya tiene la clave de la persona. Al aceptar, la clave llega una vez a `/permission` y viaja cifrada dentro del permiso (`src/seal.ts`); el asistente no puede leerla.
- Los clientes se identifican con registro dinámico o con un documento en su dirección (CIMD). Ninguno se guarda.
- Para quitar todos los permisos de alguien basta que cambie su clave. Cambiar `SEAL` se los quita a todos.
- Un código de permiso dura 60 segundos y sirve una vez. Esa cuenta la lleva un límite de Cloudflare, que es por centro de datos; la protección de fondo es PKCE.
- La lista de herramientas se lee de `/tools.json` en la web: una tarea nueva aparece sola.
- `src/picture.ts` dibuja el QR sencillo. Los colores, el logo y el marco se ponen en la web.

## Privacidad

Asistente → este servidor → `qr-links`. Lo que el asistente lee llega a la empresa que lo hace. Aquí no se guardan ni registran peticiones, claves ni contenido. Cloudflare ve direcciones IP y horas. `/open` recibe el texto de cada QR que dibuja y lo olvida.

## En tu equipo

`qr-links` con `pnpm dev`, esto con `pnpm exec wrangler dev --port 8790 --var SEAL:<32 letras o más>`, y la web compilada con `PUBLIC_AGENTS` (ver `../suite/.env.example`). Pruebas: `pnpm test`.

## Publicar

1. Subir `qr-links` con su clase `Agents`. No cambia nada para los códigos impresos.
2. Crear el Worker `holi-agents` con `SELF=https://mcp.holi.tools`, `SITE=https://holi.tools`, `LINKS=https://q.holi.tools`, el secreto `SEAL` (`openssl rand -hex 32`) y el dominio `mcp.holi.tools`. La dirección queda guardada en los asistentes: no debe cambiar.
3. Compilar la web con `PUBLIC_AGENTS=https://mcp.holi.tools`. Sin ella, la web no menciona nada de esto.
4. Conectarlo desde Claude y crear, cambiar y pausar un código.
5. Registro oficial de MCP: `server.json` con `mcp-publisher`, que hay que ejecutar donde `registry.modelcontextprotocol.io` esté permitido, probando que el dominio es nuestro con un archivo en `holi.tools/.well-known/mcp-registry-auth` o un registro TXT.

En el plan gratis, todos los Workers de la cuenta comparten 100,000 peticiones al día, también los códigos impresos de `q.holi.tools`. Si los asistentes traen mucho uso, hace falta Workers Paid.

## Registry

Published as `tools.holi/holi` in registry.modelcontextprotocol.io. To publish a change, raise `version` in `server.json`, make a new Ed25519 key, put its public half in `suite/public/.well-known/mcp-registry-auth`, publish the web, then run `mcp-publisher login http --domain=holi.tools` and `mcp-publisher publish`. The private key is not kept anywhere: a new one does the same.
