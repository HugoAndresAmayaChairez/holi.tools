import { readFile, writeFile } from "node:fs/promises";

/** Lets the pages reach the room server named in PUBLIC_DROP_RELAY, and no other. */
export default function relayHeaders() {
  return {
    name: "holi-relay-headers",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const relay = process.env.PUBLIC_DROP_RELAY;
        if (!relay) return;
        const { host, protocol } = new URL(relay);
        const web = protocol === "ws:" ? "http:" : "https:";
        const file = new URL("_headers", dir);
        const before = await readFile(file, "utf8");
        const after = before.replace("connect-src 'self'", `connect-src 'self' ${protocol}//${host} ${web}//${host}`);
        if (after === before) throw new Error("connect-src is missing in _headers");
        await writeFile(file, after);
      },
    },
  };
}
