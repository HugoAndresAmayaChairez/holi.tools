import type { Change } from "./note";

/** What the room's screen shows. The network and the preview both fill it in. */
export interface Person {
  id: string;
  name: string;
  /** What they are using, for example "iPhone". */
  device: string;
  lead: boolean;
  route?: "local" | "direct" | "relay";
  online: boolean;
  /** Lost the connection a moment ago. */
  away?: boolean;
}
export type FileState = "offer" | "wait" | "run" | "pause" | "done" | "gone" | "full" | "bad";
export interface Shared {
  id: string;
  from: string;
  name: string;
  size: number;
  type: string;
  at: number;
  state: FileState;
  moved: number;
  /** Bytes per second. */
  speed: number;
  /** A picture that can be shown right here. */
  url?: string;
  /** For our own files: how many people already have it. */
  taken?: number;
}
export interface Line {
  id: string;
  from: string;
  at: number;
  text: string;
  files: string[];
  /** The message this one answers. */
  reply?: string;
  /** Who reacted with each emoji. */
  reactions: Map<string, Set<string>>;
  removed?: boolean;
}
export interface Room {
  /** Our address is hidden from the others. */
  hidden: boolean;
  code: string;
  password: string;
  link: string;
  /** When it closes by itself. */
  until: number;
  me: string;
  people: Map<string, Person>;
  lines: Map<string, Line>;
  files: Map<string, Shared>;
}
export interface Actions {
  send(text: string, files: File[], reply?: string): void;
  react(line: Line, emoji: string): void;
  remove(line: Line): void;
  typing(): void;
  get(file: Shared): void;
  cancel(file: Shared): void;
  save(file: Shared): void;
  rename(name: string): void;
  kick(person: Person): void;
  lead(person: Person): void;
  close(): void;
  leave(): void;
  /** Starts or stops sharing our screen. */
  share(): void;
  /** Watches someone's screen, or stops watching. */
  watch(id: string | null): void;
  /** Our own change to the shared notes. */
  note: { write(change: Change): void; undo(): void; redo(): void; save(text: string): void; open(): void };
  /** The QR code for a link, as SVG. */
  qr(link: string): Promise<string>;
}
/** What is being shared right now. */
export interface Stage {
  /** How many watch ours, while we share it. */
  mine: number | null;
  sharing: string[];
  watching: string | null;
  stream: MediaStream | null;
}
export const isPicture = (type: string): boolean => /^image\/(jpeg|png|webp|gif|avif)$/.test(type);
export const showCode = (code: string): string => `${code.slice(0, 3)}-${code.slice(3)}`;
