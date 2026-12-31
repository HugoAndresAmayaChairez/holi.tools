/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />
interface ImportMetaEnv {
  /** Server that introduces the devices of a Drop room (`wss://…`). */
  readonly PUBLIC_DROP_RELAY?: string;
  /** "on" when that server has TURN. Without it Drop only connects directly and nobody can hide their IP. */
  readonly PUBLIC_DROP_TURN?: string;
  /** Server of editable codes. Without it and the next one, the site has no editable codes or pages. */
  readonly PUBLIC_QR_API?: string;
  /** Start of every short link, as it gets printed. */
  readonly PUBLIC_QR_LINKS?: string;
  /** Server for AI assistants (`web/apps/agents`). Without it the site does not mention them. */
  readonly PUBLIC_AGENTS?: string;
  /** "preview" shows how signing in with Google will look. Nothing is connected: never set it on the public site. */
  readonly PUBLIC_QR_ACCOUNT?: string;
}
