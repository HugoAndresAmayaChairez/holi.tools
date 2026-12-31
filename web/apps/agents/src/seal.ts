/**
 * Everything this server needs to remember travels sealed inside what it hands
 * out: only it can read or make these texts. That way it has no database.
 */
type Purpose = "client" | "request" | "code" | "access" | "refresh";

const secrets = new Map<string, Promise<CryptoKey>>();
function cipher(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("SEAL is missing or too short");
  let key = secrets.get(secret);
  if (!key) {
    key = crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)).then((bytes) => crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]));
    secrets.set(secret, key);
  }
  return key;
}

export const toBase64 = (bytes: Uint8Array): string => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
export const toText = (bytes: Uint8Array): string =>
  toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const toBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (letter) => letter.charCodeAt(0));

/** `seconds` is how long it can be opened; without it, always. */
export async function seal(secret: string, purpose: Purpose, content: object, seconds?: number): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const text = JSON.stringify({ content, ends: seconds && Date.now() + seconds * 1000 });
  const closed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(purpose) }, await cipher(secret), new TextEncoder().encode(text));
  return toText(new Uint8Array([...iv, ...new Uint8Array(closed)]));
}

/** What was sealed for this purpose, or null when it is not ours, was changed or ended. */
export async function open<T>(secret: string, purpose: Purpose, text: string): Promise<T | null> {
  const key = await cipher(secret);
  try {
    const bytes = toBytes(text);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(purpose) }, key, bytes.slice(12));
    const { content, ends } = JSON.parse(new TextDecoder().decode(plain));
    return ends && ends < Date.now() ? null : content;
  } catch {
    return null;
  }
}
