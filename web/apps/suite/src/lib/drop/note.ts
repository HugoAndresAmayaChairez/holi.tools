/**
 * The notes everyone in the room writes at once. Yjs merges what each person
 * types, in any order and after any cut. It loads only when someone uses them.
 */
import { newId, type Message } from "./protocol";
import type { Doc, Text, UndoManager } from "yjs";

export type NotePart = Extract<Message, { t: "note" }>;
export const MAX_NOTE = 50_000;
/** Fits in the largest message every browser accepts. */
const PART = 40_000;
export const MAX_PARTS = 100;

export interface Change {
  at: number;
  gone: number;
  add: string;
}
/** The one stretch that differs, without cutting an emoji in half. */
export function changeOf(before: string, after: string): Change {
  const most = Math.min(before.length, after.length);
  let at = 0;
  while (at < most && before[at] === after[at]) at++;
  const low = (text: string, i: number) => i > 0 && i < text.length && /[\udc00-\udfff]/.test(text[i]) && /[\ud800-\udbff]/.test(text[i - 1]);
  if (low(before, at) || low(after, at)) at--;
  let end = 0;
  while (end < most - at && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  if (low(before, before.length - end) || low(after, after.length - end)) end--;
  return { at, gone: before.length - at - end, add: after.slice(at, after.length - end) };
}
/** Where a cursor ends up after someone else's change. */
export function follow(cursor: number, { at, gone, add }: Change): number {
  if (cursor <= at) return cursor;
  return cursor >= at + gone ? cursor + add.length - gone : at + add.length;
}
export function split(update: Uint8Array): NotePart[] {
  let text = "";
  for (let at = 0; at < update.length; at += 8192) text += String.fromCharCode(...update.subarray(at, at + 8192));
  text = btoa(text);
  const id = newId();
  const parts = Math.max(1, Math.ceil(text.length / PART));
  return Array.from({ length: parts }, (_, part) => ({ t: "note", id, part, parts, data: text.slice(part * PART, (part + 1) * PART) }));
}
/** Puts the parts from one device back together. They arrive in order. */
export class Joiner {
  private id = "";
  private got: string[] = [];
  add({ id, part, parts, data }: NotePart): Uint8Array | null {
    if (part === 0) {
      this.id = id;
      this.got = [];
    }
    if (id !== this.id || part !== this.got.length) return null;
    this.got.push(data);
    if (this.got.length < parts) return null;
    const text = this.got.join("");
    this.got = [];
    this.id = "";
    try {
      return Uint8Array.from(atob(text), (one) => one.charCodeAt(0));
    } catch {
      return null;
    }
  }
}

export class Note {
  private constructor(
    private yjs: typeof import("yjs"),
    private doc: Doc,
    private body: Text,
    private history: UndoManager,
  ) {}
  /** `tell` gets our own changes; `changed` runs when the text is no longer what this screen wrote. */
  static async open(tell: (parts: NotePart[]) => void, changed: () => void): Promise<Note> {
    const yjs = await import("yjs");
    const doc = new yjs.Doc();
    const body = doc.getText("note");
    const history = new yjs.UndoManager(body, { trackedOrigins: new Set(["me"]) });
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== "them") tell(split(update));
      if (origin !== "me") changed();
    });
    return new Note(yjs, doc, body, history);
  }
  get text(): string {
    return this.body.toString();
  }
  write({ at, gone, add }: Change): void {
    this.doc.transact(() => {
      if (gone) this.body.delete(at, gone);
      if (add) this.body.insert(at, add);
    }, "me");
  }
  read(update: Uint8Array): void {
    try {
      this.yjs.applyUpdate(this.doc, update, "them");
    } catch (error) {
      console.warn("drop", error);
    }
  }
  /** Everything, for whoever arrives or comes back. */
  whole(): NotePart[] {
    return split(this.yjs.encodeStateAsUpdate(this.doc));
  }
  undo = () => void this.history.undo();
  redo = () => void this.history.redo();
}
