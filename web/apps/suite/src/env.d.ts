/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />
interface ImportMetaEnv {
  /** Server of editable codes. Without it and the next one, the site has no editable codes or pages. */
  readonly PUBLIC_QR_API?: string;
  /** Start of every short link, as it gets printed. */
  readonly PUBLIC_QR_LINKS?: string;
  /** "preview" shows how signing in with Google will look. Nothing is connected: never set it on the public site. */
  readonly PUBLIC_QR_ACCOUNT?: string;
}
