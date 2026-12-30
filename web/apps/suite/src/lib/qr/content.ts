import { t } from "../i18n";
/** What a code can hold, the fields each kind asks for and its encoded text. */
export type Data = Record<string, string>;

export interface Field {
  id: string;
  label: string;
  hint?: string;
  type?: "text" | "url" | "tel" | "email" | "datetime-local" | "area" | "select";
  options?: [value: string, label: string][];
  optional?: boolean;
}

export interface Kind {
  id: string;
  name: string;
  icon: string;
  help: string;
  title: string;
  fields: Field[];
  build(data: Data): string;
}

const value = (data: Data, key: string) => (data[key] ?? "").trim();
const digits = (text: string) => text.replace(/\D/g, "");
const phone = (text: string) => (text.trim().startsWith("+") ? "+" : "") + digits(text);
const handle = (text: string) => encodeURIComponent(text.trim().replace(/^@/, ""));
const escapeWifi = (text: string) => text.replace(/([\\;,:"])/g, "\\$1");
const escapeCard = (text: string) =>
  text.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** Phones open a bare domain as a search, so links always carry a scheme. */
export function link(text: string): string {
  const url = text.trim();
  if (!url || /^[a-z][a-z\d+.-]*:/i.test(url) && !/^[\w.-]+:\d+(\/|$)/.test(url)) return url;
  return `https://${url}`;
}

const card = (rows: [string, string][]) =>
  rows.filter(([, text]) => text).map(([key, text]) => `${key}:${text}`).join("\r\n");
const stamp = (local: string) => {
  const flat = local.replace(/[-:]/g, "");
  return flat.length === 13 ? `${flat}00` : flat;
};
const profile = (id: string, name: string, icon: string, base: string, help: string): Kind => ({
  id,
  name,
  icon,
  help,
  title: t("Síguenos"),
  fields: [{ id: "user", label: t("Usuario"), hint: t("Sin @") }],
  build: (d) => {
    const user = value(d, "user");
    return /^https?:\/\//i.test(user) ? user : user && base + handle(user);
  },
});

const TEL: Field = { id: "tel", label: t("Teléfono"), type: "tel", hint: t("Con clave de país") };
const MSG: Field = { id: "msg", label: t("Mensaje"), type: "area", optional: true };

export const KINDS: Kind[] = [
  {
    id: "url",
    name: t("Enlace"),
    icon: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17",
    help: t("Al escanearlo se abre esta página."),
    title: t("Visítanos"),
    fields: [{ id: "url", label: t("Dirección"), type: "url", hint: "https://…" }],
    build: (d) => link(value(d, "url")),
  },
  {
    id: "wifi",
    name: t("Wifi"),
    icon: "M3 9a13 13 0 0 1 18 0M6.5 12.5a8 8 0 0 1 11 0M10 16a3 3 0 0 1 4 0M12 19.5v.01",
    help: t("Quien lo escanea se conecta sin escribir la contraseña."),
    title: t("Wifi gratis"),
    fields: [
      { id: "ssid", label: t("Nombre de la red") },
      { id: "pass", label: t("Contraseña"), optional: true },
      {
        id: "sec",
        label: t("Seguridad"),
        type: "select",
        options: [["WPA", t("WPA o WPA2")], ["SAE", t("Solo WPA3")], ["WEP", "WEP"], ["nopass", t("Sin contraseña")]],
      },
    ],
    build: (d) => {
      const ssid = d.ssid ?? "";
      if (!ssid.trim()) return "";
      const open = d.sec === "nopass" || !d.pass;
      const secret = open ? "" : `P:${escapeWifi(d.pass)};`;
      return `WIFI:T:${open ? "nopass" : d.sec || "WPA"};S:${escapeWifi(ssid)};${secret};`;
    },
  },
  {
    id: "vcard",
    name: t("Contacto"),
    icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20a7.5 7.5 0 0 1 15 0",
    help: t("Al escanearlo se puede guardar el contacto."),
    title: t("Mi contacto"),
    fields: [
      { id: "name", label: t("Nombre") },
      { id: "tel", label: t("Teléfono"), type: "tel", optional: true },
      { id: "mail", label: t("Correo"), type: "email", optional: true },
      { id: "org", label: t("Empresa"), optional: true },
      { id: "role", label: t("Puesto"), optional: true },
      { id: "web", label: t("Sitio web"), type: "url", optional: true },
    ],
    build: (d) => {
      const name = value(d, "name");
      if (!name) return "";
      const [first, ...rest] = name.split(/\s+/);
      return card([
        ["BEGIN", "VCARD"],
        ["VERSION", "3.0"],
        ["N", `${escapeCard(rest.join(" "))};${escapeCard(first)};;;`],
        ["FN", escapeCard(name)],
        ["ORG", escapeCard(value(d, "org"))],
        ["TITLE", escapeCard(value(d, "role"))],
        ["TEL", phone(value(d, "tel"))],
        ["EMAIL", value(d, "mail")],
        ["URL", link(value(d, "web"))],
        ["END", "VCARD"],
      ]);
    },
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    icon: "M4 20l1.3-4A8 8 0 1 1 8.5 19zM9 10h6M9 13.5h4",
    help: t("Abre una conversación con el mensaje escrito."),
    title: t("Escríbenos"),
    fields: [TEL, MSG],
    build: (d) => {
      const number = digits(value(d, "tel"));
      const text = value(d, "msg");
      return number && `https://wa.me/${number}${text && `?text=${encodeURIComponent(text)}`}`;
    },
  },
  {
    id: "text",
    name: t("Texto"),
    icon: "M5 6h14M5 11h14M5 16h9",
    help: t("Al escanearlo se muestra el texto, sin internet."),
    title: t("Léeme"),
    fields: [{ id: "text", label: t("Texto"), type: "area" }],
    build: (d) => value(d, "text"),
  },
  {
    id: "mail",
    name: t("Correo"),
    icon: "M4 6h16v12H4zM4 7l8 6 8-6",
    help: t("Abre un correo nuevo ya escrito."),
    title: t("Escríbenos"),
    fields: [
      { id: "mail", label: t("Correo"), type: "email" },
      { id: "subject", label: t("Asunto"), optional: true },
      MSG,
    ],
    build: (d) => {
      const to = value(d, "mail");
      const query = [["subject", value(d, "subject")], ["body", value(d, "msg")]]
        .filter(([, text]) => text)
        .map(([key, text]) => `${key}=${encodeURIComponent(text)}`)
        .join("&");
      return to && `mailto:${to}${query && `?${query}`}`;
    },
  },
  {
    id: "place",
    name: t("Lugar"),
    icon: "M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5",
    help: t("Abre el lugar en el mapa."),
    title: t("Cómo llegar"),
    fields: [{ id: "place", label: t("Dirección o coordenadas"), hint: "19.4326, -99.1332" }],
    build: (d) => {
      const place = value(d, "place");
      return place && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
    },
  },
  {
    id: "event",
    name: t("Evento"),
    icon: "M5 6h14v14H5zM5 10.5h14M9 3.5V7M15 3.5V7",
    help: t("Agrega el evento al calendario."),
    title: t("Te esperamos"),
    fields: [
      { id: "event", label: t("Nombre del evento") },
      { id: "start", label: t("Empieza"), type: "datetime-local" },
      { id: "end", label: t("Termina"), type: "datetime-local", optional: true },
      { id: "where", label: t("Lugar"), optional: true },
    ],
    build: (d) => {
      const name = value(d, "event");
      const start = value(d, "start");
      if (!name || !start) return "";
      return card([
        ["BEGIN", "VCALENDAR"],
        ["VERSION", "2.0"],
        ["BEGIN", "VEVENT"],
        ["SUMMARY", escapeCard(name)],
        ["DTSTART", stamp(start)],
        ["DTEND", stamp(value(d, "end"))],
        ["LOCATION", escapeCard(value(d, "where"))],
        ["END", "VEVENT"],
        ["END", "VCALENDAR"],
      ]);
    },
  },
  {
    id: "call",
    name: t("Llamada"),
    icon: "M6 4h3.5L11 8.5 9 10a12 12 0 0 0 5 5l1.5-2 4.5 1.500V18a2 2 0 0 1-2 2A14 14 0 0 1 4 6a2 2 0 0 1 2-2z",
    help: t("Prepara la llamada a este número."),
    title: t("Llámanos"),
    fields: [TEL],
    build: (d) => (digits(value(d, "tel")) ? `tel:${phone(value(d, "tel"))}` : ""),
  },
  {
    id: "sms",
    name: "SMS",
    icon: "M4 5h16v11H10l-4 4v-4H4zM8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01",
    help: t("Abre un mensaje de texto ya escrito."),
    title: t("Escríbenos"),
    fields: [TEL, MSG],
    build: (d) => {
      const text = value(d, "msg");
      return digits(value(d, "tel")) ? `SMSTO:${phone(value(d, "tel"))}${text && `:${text}`}` : "";
    },
  },
  profile(
    "instagram",
    "Instagram",
    "M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M16.5 7.5v.01",
    "https://instagram.com/",
    t("Abre este perfil."),
  ),
  profile(
    "tiktok",
    "TikTok",
    "M13 4v11.5A3.5 3.5 0 1 1 9.5 12M13 4c.4 3 2.5 4.7 5.5 5",
    "https://www.tiktok.com/@",
    t("Abre este perfil."),
  ),
  profile(
    "facebook",
    "Facebook",
    "M14 21v-8h3l.5-3.500H14V7.500C14 6.4 14.5 6 15.6 6h2V3h-3c-2.8 0-4.1 1.7-4.1 4.200v2.300H8V13h2.500v8z",
    "https://www.facebook.com/",
    t("Abre esta página."),
  ),
  profile(
    "youtube",
    "YouTube",
    "M4 7.500A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.500v9a2.5 2.5 0 0 1-2.5 2.500h-11A2.5 2.5 0 0 1 4 16.500zM10.5 9.200v5.600l4.5-2.800z",
    "https://www.youtube.com/@",
    t("Abre este canal."),
  ),
  {
    id: "app",
    name: "App",
    icon: "M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 17.500h2",
    help: t("Abre la app en su tienda."),
    title: t("Descarga la app"),
    fields: [{ id: "store", label: t("Enlace de la tienda"), type: "url", hint: "https://…" }],
    build: (d) => link(value(d, "store")),
  },
  {
    id: "review",
    name: t("Reseña"),
    icon: "M12 4l2.5 5.2 5.7.8-4.1 4 1 5.700L12 17l-5.1 2.7 1-5.7-4.1-4 5.7-.8z",
    help: t("Lleva a la página donde te pueden calificar."),
    title: t("Califícanos"),
    fields: [{ id: "review", label: t("Enlace para reseñas"), type: "url", hint: "https://…" }],
    build: (d) => link(value(d, "review")),
  },
  {
    id: "bitcoin",
    name: "Bitcoin",
    icon: "M9 5v14M8 5h5.500a3.3 3.3 0 0 1 0 6.600H9h5a3.7 3.7 0 0 1 0 7.400H8M11 3v2M11 19v2",
    help: t("Abre una cartera con esta dirección."),
    title: t("Paga aquí"),
    fields: [
      { id: "btc", label: t("Dirección de la cartera"), hint: "bc1…" },
      { id: "amount", label: t("Cantidad en BTC"), optional: true },
    ],
    build: (d) => {
      const amount = value(d, "amount").replace(",", ".");
      const query = /^\d*\.?\d+$/.test(amount) ? `?amount=${amount}` : "";
      return value(d, "btc") && `bitcoin:${value(d, "btc")}${query}`;
    },
  },
];

export const kindOf = (id: string): Kind => KINDS.find((kind) => kind.id === id) ?? KINDS[0];

/** The name proposed when a code is saved. */
export function suggestName(kind: Kind, data: Data): string {
  const first = value(data, kind.fields[0].id).split("\n")[0].replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  const text = kind.id === "url" || kind.id === "text" ? first : `${kind.name} ${first}`;
  return text.length > 40 ? `${text.slice(0, 39).trim()}…` : text.trim() || kind.name;
}
