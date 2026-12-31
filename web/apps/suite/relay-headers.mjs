import { readFile, writeFile } from "node:fs/promises";

/** Lets the pages reach the servers named when building (PUBLIC_DROP_RELAY, PUBLIC_QR_API and PUBLIC_AGENTS), and no other. */
export default function relayHeaders() {
  return {
    name: "holi-relay-headers",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const { PUBLIC_DROP_RELAY: relay, PUBLIC_QR_API: codes, PUBLIC_AGENTS: agents } = process.env;
        const hosts = [];
        if (codes) hosts.push(new URL(codes).origin);
        if (codes && agents) hosts.push(new URL(agents).origin);
        if (relay) {
          const { host, protocol } = new URL(relay);
          hosts.push(`${protocol}//${host}`, `${protocol === "ws:" ? "http:" : "https:"}//${host}`);
        }
        if (!hosts.length) return;
        const file = new URL("_headers", dir);
        const before = await readFile(file, "utf8");
        const after = before.replace("connect-src 'self'", `connect-src 'self' ${hosts.join(" ")}`);
        if (after === before) throw new Error("connect-src is missing in _headers");
        await writeFile(file, after);
      },
    },
  };
}
