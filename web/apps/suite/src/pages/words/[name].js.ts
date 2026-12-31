import type { APIRoute } from "astro";
import { files } from "../../lib/i18n/carry";

/** The texts of each language, one file for each. */
export const getStaticPaths = () => files().map(({ name, body }) => ({ params: { name }, props: { body } }));
export const GET: APIRoute = ({ props }) => new Response(props.body, { headers: { "Content-Type": "text/javascript; charset=utf-8" } });
