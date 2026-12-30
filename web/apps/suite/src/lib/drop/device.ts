import { t } from "../i18n";
import { newId, type Device, type DeviceKind } from "./protocol";

/** What this browser calls itself, for example "iPhone" or "Windows · Firefox". */
export function describe(agent: string, touch: number): { name: string; kind: DeviceKind } {
  const browser = /Edg/.test(agent) ? "Edge" : /OPR/.test(agent) ? "Opera" : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : "Safari";
  if (/iPhone/.test(agent)) return { name: "iPhone", kind: "phone" };
  // An iPad says it is a Mac, but no Mac has a touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touch > 1)) return { name: "iPad", kind: "tablet" };
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? { name: t("Celular Android"), kind: "phone" } : { name: t("Tableta Android"), kind: "tablet" };
  const system = /Windows/.test(agent) ? "Windows" : /Macintosh/.test(agent) ? "Mac" : /CrOS/.test(agent) ? "Chromebook" : "Linux";
  return { name: `${system} · ${browser}`, kind: "computer" };
}

/** Reloading keeps the identity so a cut transfer can resume; a copied tab gets its own. */
export function thisDevice(): Device {
  const reloaded = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload";
  let id = "";
  try {
    id = (reloaded && sessionStorage.getItem("holi.drop.id")) || newId();
    sessionStorage.setItem("holi.drop.id", id);
  } catch {
    id ||= newId();
  }
  const { name, kind } = describe(navigator.userAgent, navigator.maxTouchPoints);
  return { id, name, kind, label: name };
}
