import type { Page, Rules } from "@holi/qr-live";

export interface Code {
  id: string;
  state: "on" | "paused" | "blocked";
  target: string | null;
  page: Page | null;
  rules: Rules;
  look: Record<string, unknown>;
  total: number;
  updated: number;
}
export type Sums = Record<"days" | "countries" | "devices", { name: string; n: number }[]>;

/** What went wrong, in words an assistant can act on. */
const WHY: Record<string, string> = {
  address: "The address must be a complete public web address, like https://example.com/menu.",
  unsafe: "That address is on a domain known for malware or phishing, so Holi does not accept it.",
  loop: "Use the final address, not another Holi short link.",
  title: "The page needs a title.",
  rules: "Check the end date (YYYY-MM-DD) and the addresses for iPhone and Android.",
  size: "The content is too big.",
  full: "This key reached the maximum number of editable codes.",
  busy: "Too many requests. Wait a minute and try again.",
  blocked: "Holi blocked this code because it led to a dangerous site.",
  missing: "No code with that id belongs to this person. Use list_codes to see theirs.",
  retired: "The person changed their Holi key, so this connection no longer works. Ask them to disconnect Holi and connect it again.",
};
export class CodesError extends Error {
  constructor(readonly code: string) {
    super(WHY[code] ?? "Holi could not do it right now. Try again in a moment.");
  }
}

/** The editable codes of one key, through the server that keeps them. */
export function codesOf(server: Fetcher, key: string) {
  const call = async <T>(method: string, route: string, body?: object): Promise<T> => {
    const reply = await server.fetch(`https://codes/api/links${route}`, {
      method,
      headers: { Authorization: `Bearer ${key}` },
      body: body && JSON.stringify(body),
    });
    const answer = await reply.json<T & { error?: string }>();
    if (!reply.ok) throw new CodesError(answer.error ?? "server");
    return answer;
  };
  return {
    list: () => call<{ links: Code[]; known: boolean }>("GET", ""),
    get: (id: string) => call<Code>("GET", `/${encodeURIComponent(id)}`),
    create: (body: object) => call<Code>("POST", "", body),
    change: (id: string, body: object) => call<Code>("PATCH", `/${encodeURIComponent(id)}`, body),
    visits: (id: string) => call<Sums>("GET", `/${encodeURIComponent(id)}/scans`),
  };
}
