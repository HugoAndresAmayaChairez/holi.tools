/** Reads the text file of a WhatsApp export, from Android or iPhone and in any language. */

export type Kind = "text" | "photo" | "sticker" | "video" | "voice" | "audio" | "doc" | "contact";
export interface Message {
  /** Milliseconds, as if the phone's own clock were UTC. */
  at: number;
  /** Empty for WhatsApp's own notices. */
  who: string;
  text: string;
  kind: Kind;
  /** Attached file; absent when the export left it out. */
  file?: string;
  /** WhatsApp says there was a file but did not include it. */
  missing?: boolean;
  deleted?: boolean;
  edited?: boolean;
}
export type Order = "dmy" | "mdy" | "ymd";
export interface Chat {
  title: string;
  group: boolean;
  messages: Message[];
  /** Who wrote, most active first. */
  people: { name: string; count: number }[];
  order: Order;
  /** The dates could be read both ways, so the person may have to choose. */
  unsure: boolean;
  /** The phone writes times with a. m. and p. m. */
  half: boolean;
}

const MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const bare = (text: string) => text.replace(MARKS, "");

// Day, month and year in any order, then the time, with the half of the day before or after it.
const HALF = "(?:[ap]\\.?[\\s\\u00a0\\u202f]?m\\.?|午前|午後|上午|下午|오전|오후|ص|م)";
const HEAD = new RegExp(
  `^(\\[?)(\\d{1,4})([./-]) ?(\\d{1,2})[./-] ?(\\d{1,4})\\.?[,،]?[\\s\\u00a0\\u202f]+(${HALF})?[\\s\\u00a0\\u202f]?(\\d{1,2})[:.](\\d{2})(?:[:.](\\d{2}))?[\\s\\u00a0\\u202f]?(${HALF})?(\\]|[\\s\\u00a0]-)[\\s\\u00a0]?`,
  "i",
);
const LATE = /^p|午後|下午|오후|م/i;

const DELETED =
  /^(?:(?:este mensaje fue eliminado|se eliminó este mensaje|eliminaste este mensaje|this message was deleted|you deleted this message|esta mensagem foi apagada|mensagem apagada|você apagou esta mensagem|ce message a été supprimé|vous avez supprimé ce message|diese nachricht wurde gelöscht|du hast diese nachricht gelöscht|questo messaggio è stato eliminato|hai eliminato questo messaggio)\.?|(?:el administrador|admin) .{1,80} (?:eliminó este mensaje|deleted this message)\.?)$/i;
const EDITED = /\s*<(?:se editó este mensaje|this message was edited|mensagem editada|ce message a été modifié|diese nachricht wurde bearbeitet|questo messaggio è stato modificato)\.?>\s*$/i;
const ATTACHED = /^(?:archivo adjunto|file attached|arquivo anexado|ficheiro anexado|datei angehängt|fichier joint|file allegato|bestand bijgevoegd)$/i;
/** The words iPhones and Androids leave when the export has no files. */
const LEFT_OUT: [RegExp, Kind][] = [
  [/^<?(?:multimedia omitido|archivo omitido|media omitted|mídia oculta|arquivo de mídia oculto|médias omis|medien ausgeschlossen|media omessi|media weggelaten)>?$/i, "doc"],
  [/^(?:imagen omitida|image omitted|imagem ocultada|image absente|bild weggelassen|immagine omessa)$/i, "photo"],
  [/^(?:sticker omitido|sticker omitted|figurinha omitida|sticker omis|sticker weggelassen|sticker omesso)$/i, "sticker"],
  [/^(?:video omitido|video omitted|vídeo omitido|vidéo absente|video weggelassen|video omesso|gif omitido|gif omitted|gif retiré|gif weggelassen|gif esclusa)$/i, "video"],
  [/^(?:audio omitido|audio omitted|áudio ocultado|audio omis|audio weggelassen|audio omesso)$/i, "voice"],
  [/^(?:tarjeta de contacto omitida|contact card omitted|cartão do contato omitido|fiche contact omise|kontaktkarte ausgelassen|scheda contatto omessa)$/i, "contact"],
  // iPhones write the name before it: "Plan.pdf • 3 pages document omitted".
  [/^(?:[^\n]{1,200}\.\w{1,5}(?:\s*•[^\n]*)?\s)?(?:documento omitido|document omitted|documento omesso|document manquant|dokument weggelassen)$/i, "doc"],
];
const LOCKED = /cifrad|encrypt|criptograf|chiffr|verschlüssel|crittograf|versleuteld/i;
/** Words of a notice such as: Ana changed the subject to "Trip: Oaxaca". */
const NOTICE = /\S\s+(?:cambió|cambiaste|creó|creaste|añadió|añadiste|agregó|agregaste|eliminó|se unió|salió|fijó|changed|created|added|removed|joined|left|pinned|alterou|criou|adicionou|hat|a modifié|a créé)\s+\S/i;
/** A quote that opens before the colon and closes after it, which names do not do. */
const halfQuoted = (name: string): boolean => (name.match(/["“”„«»]/g)?.length ?? 0) % 2 === 1;
const MADE = /cre(?:ó|aste) (?:el |este )?grupo|created (?:this )?group|criou (?:o |este )?grupo|gruppe .*erstellt/i;

export function kindOf(name: string): Kind {
  const end = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (/^STK-|-STICKER-/.test(name) || end === "webp") return "sticker";
  if (/^(jpe?g|png|gif|heic|heif|avif|bmp)$/.test(end)) return "photo";
  if (/^(mp4|mov|3gp|m4v|webm|mkv|avi)$/.test(end)) return "video";
  if (/^PTT-/.test(name) || end === "opus") return "voice";
  if (/^(m4a|mp3|aac|ogg|amr|wav|flac)$/.test(end)) return "audio";
  return end === "vcf" ? "contact" : "doc";
}

interface Raw {
  a: number;
  b: number;
  c: number;
  time: number;
  who: string;
  lines: string[];
  /** The first line with the name, in case it was not a name. */
  whole: string;
  /** iPhones put an invisible mark before the words WhatsApp writes by itself. */
  marked: boolean;
}

const DIGITS = /[\u0660-\u0669\u06f0-\u06f9]/g;
/** The date at the start of a line and how much of the line it takes, invisible marks included. */
function headOf(line: string): { found: RegExpExecArray; length: number } | null {
  const start = line.slice(0, 80);
  if (!/^[\u200e\u200f\u202a-\u202e\ufeff]*\[?[\u200e\u200f]*[\d\u0660-\u0669\u06f0-\u06f9]/.test(start)) return null;
  // Phones in Arabic or Hebrew put marks inside the date, and some write other digits.
  const found = HEAD.exec(bare(start).replace(DIGITS, (digit) => String(digit.charCodeAt(0) & 15)));
  if (!found) return null;
  let length = 0;
  for (let seen = 0; seen < found[0].length; length++) if (bare(line[length])) seen++;
  return { found, length };
}

function cut(text: string): { raws: Raw[]; half: boolean; phone: boolean } {
  const raws: Raw[] = [];
  let shape = "";
  let half = false;
  let phone = false;
  for (const whole of text.split(/\r\n|\n|\r/)) {
    const head = headOf(whole);
    const found = head?.found;
    // A chat pasted inside a message starts with a date too. All the dates of an export are written alike.
    const now = found ? [found[1], found[3], found[2].length === 4, found[5].length === 4, !!found[9], !!(found[6] ?? found[10]), found[11]].join() : "";
    if (!head || !found || (shape && now !== shape)) {
      raws.at(-1)?.lines.push(whole);
      continue;
    }
    shape ||= now;
    phone = found[1] === "[";
    const side = found[6] ?? found[10];
    let hour = Number(found[7]);
    if (side) {
      half = true;
      hour = (hour % 12) + (LATE.test(side) ? 12 : 0);
    }
    const rest = whole.slice(head.length);
    const named = /^([^:]{1,100}?):[\u200f]?(?: |$)/.exec(rest);
    const name = named ? bare(named[1]).replace(/^~[\s\u00a0\u202f]*/, "").trim() : "";
    const words = name ? rest.slice(named![0].length) : rest;
    raws.push({
      a: Number(found[2]),
      b: Number(found[4]),
      c: Number(found[5]),
      time: ((hour * 60 + Number(found[8])) * 60 + Number(found[9] ?? 0)) * 1000,
      who: name,
      lines: [words],
      whole: rest,
      marked: /^\u200e/.test(words),
    });
  }
  if (!phone) {
    // "Left" or 'Juan "El Güero"' are fine names: a notice has a sentence and an open quote before its colon.
    for (const raw of raws)
      if (NOTICE.test(raw.who) && halfQuoted(raw.who)) {
        raw.who = "";
        raw.lines[0] = raw.whole;
      }
  }
  return { raws, half, phone };
}

const day = (raw: Raw, order: Order): number => {
  const [year, month, date] = order === "ymd" ? [raw.a, raw.b, raw.c] : order === "dmy" ? [raw.c, raw.b, raw.a] : [raw.c, raw.a, raw.b];
  return month < 1 || month > 12 || date < 1 || date > 31 ? NaN : Date.UTC(year < 100 ? 2000 + year : year, month - 1, date);
};

function guess(raws: Raw[]): { order: Order; unsure: boolean } {
  if (raws.some(({ a }) => a > 31)) return { order: "ymd", unsure: false };
  const wrong = (order: Order) => raws.reduce((sum, raw) => sum + (Number.isNaN(day(raw, order)) ? 1 : 0), 0);
  const [dmy, mdy] = [wrong("dmy"), wrong("mdy")];
  if (dmy !== mdy) return { order: dmy < mdy ? "dmy" : "mdy", unsure: false };
  // Both readings are possible: the right one keeps the messages in order.
  const jumps = (order: Order) => raws.reduce((sum, raw, at) => sum + (at && day(raw, order) < day(raws[at - 1], order) ? 1 : 0), 0);
  const [one, other] = [jumps("dmy"), jumps("mdy")];
  if (one !== other) return { order: one < other ? "dmy" : "mdy", unsure: false };
  return { order: "dmy", unsure: raws.some(({ a, b }) => a !== b) };
}

/** The other person or the group, from the name WhatsApp gives the file. */
export function titleOf(file: string): string {
  const clean = bare(file.normalize("NFC")).replace(/\.(zip|txt)$/i, "").replace(/\s*\(\d+\)$/, "");
  const found =
    /^(?:chat de whatsapp con|whatsapp chat with|conversa do whatsapp com|discussion whatsapp avec|whatsapp[- ]chat mit|chat whatsapp con)\s+(.+)$/i.exec(clean) ??
    /^(?:whatsapp chat|chat de whatsapp|conversa do whatsapp|chat whatsapp|discussion whatsapp)\s+-\s+(.+)$/i.exec(clean);
  return found?.[1].trim() ?? "";
}

/** `files` are the names that came with the text; `order` replaces the guess about the dates. */
export function parseChat(text: string, source: string, files: ReadonlySet<string>, order?: Order): Chat | null {
  const { raws, half, phone } = cut(text);
  if (!raws.length) return null;
  const guessed = guess(raws);
  const chosen = order ?? guessed.order;
  let title = titleOf(source);
  const first = raws[0];
  // iPhones sign notices with the name of the chat.
  if (phone && first.who && first.marked && LOCKED.test(first.lines[0])) title ||= first.who;
  const made = raws.slice(0, 200).some((raw) => (!raw.who || raw.who === title) && MADE.test(raw.lines[0]));
  const others = new Set(raws.filter((raw) => raw.who && raw.who !== title).map((raw) => raw.who));
  const group = made || others.size > 2 || (others.size === 2 && raws.some((raw) => raw.who === title && title !== ""));

  let last = 0;
  const messages = raws.map((raw): Message => {
    const date = day(raw, chosen);
    // A date that does not exist keeps the message next to its neighbours.
    last = Number.isNaN(date) ? last : date + raw.time;
    const whole = bare(raw.lines.join("\n")).replace(/\s+$/, "");
    const message: Message = { at: last, who: raw.who, text: whole, kind: "text" };
    if (!raw.who) return message;

    const tagged = /<[^:<>\n]{2,24}:\s*([^<>\n]+\.\w{1,5})>/.exec(whole);
    const [top, ...under] = whole.split("\n");
    const plain = /^(.+\.\w{1,5}) \(([^()]+)\)$/.exec(top);
    if (tagged && (raw.lines.join("\n").includes("\u200e<") || files.has(tagged[1]))) {
      message.file = tagged[1];
      message.text = whole.replace(tagged[0], "").trim();
    } else if (plain && (files.has(plain[1].normalize("NFC")) || ATTACHED.test(plain[2]))) {
      message.file = plain[1];
      message.text = under.join("\n").trim();
    }
    if (message.file) {
      message.file = message.file.normalize("NFC");
      message.kind = kindOf(message.file);
      // Documents repeat their own name as the caption.
      if (message.text === message.file || message.text === message.file.replace(/\.\w+$/, "")) message.text = "";
      message.missing = !files.has(message.file);
    } else {
      const out = LEFT_OUT.find(([words]) => words.test(top));
      if (out) {
        message.kind = out[1];
        message.missing = true;
        const name = /^(.+\.\w{1,5})(?:\s*•.*)?\s+\S+\s+\S+$/.exec(top)?.[1] ?? "";
        message.text = [name, ...under].join("\n").trim();
      }
    }
    if (EDITED.test(message.text)) {
      message.text = message.text.replace(EDITED, "");
      message.edited = true;
    }
    if (DELETED.test(message.text)) message.deleted = true;
    if (raw.marked && message.kind === "text" && !message.deleted && !message.edited && raw.who === title && (group || LOCKED.test(message.text))) message.who = "";
    return message;
  });

  const counts = new Map<string, number>();
  for (const { who } of messages) if (who) counts.set(who, (counts.get(who) ?? 0) + 1);
  const people = [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  return { title, group, messages, people, order: chosen, unsure: guessed.unsure, half };
}

/** In a chat of two, the file is named after the other person. */
export function guessMe(chat: Chat): string {
  if (chat.group || chat.people.length !== 2) return "";
  return chat.people.find(({ name }) => name !== chat.title)?.name ?? "";
}
