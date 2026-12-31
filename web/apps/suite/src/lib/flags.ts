/** What this build has. Texts read it too, so it stays apart from the list of pages. */

/** The room server can pass data along when two devices cannot connect directly. */
export const DROP_TURN = import.meta.env.PUBLIC_DROP_TURN === "on";
/** Editable codes and hosted pages need their server; without its address the site leaves them out. */
export const LIVE = !!(import.meta.env.PUBLIC_QR_API && import.meta.env.PUBLIC_QR_LINKS);
/** Server for AI assistants, which works on the editable codes. */
export const AGENTS = LIVE ? (import.meta.env.PUBLIC_AGENTS ?? "").replace(/\/$/, "") : "";
/** Screens of the account that is not connected yet, only in test versions. */
export const ACCOUNT_PREVIEW = LIVE && import.meta.env.PUBLIC_QR_ACCOUNT === "preview";
