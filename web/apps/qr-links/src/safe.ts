/**
 * Whether none of these addresses is on a domain known for malware or phishing.
 * Only the domain is asked for. When the service does not answer, the link is
 * let through: a check that is down must not stop people from working.
 */
export async function safe(addresses: string[], service: string): Promise<boolean> {
  if (!service) return true;
  const hosts = [...new Set(addresses.map((address) => new URL(address).hostname))];
  const answers = await Promise.all(
    hosts.map(async (host) => {
      try {
        const reply = await fetch(`${service}?name=${encodeURIComponent(host)}&type=A`, {
          headers: { Accept: "application/dns-json" },
          signal: AbortSignal.timeout(2500),
        });
        const { Answer = [] } = await reply.json<{ Answer?: { data: string }[] }>();
        return !Answer.some(({ data }) => data === "0.0.0.0");
      } catch {
        return true;
      }
    }),
  );
  return answers.every(Boolean);
}
