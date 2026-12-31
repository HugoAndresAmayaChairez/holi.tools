/** The little of XML that an invoice uses. Workers have no DOMParser, and nothing here opens links or outside entities. */
export interface Node {
  /** Without its prefix: "Comprobante" for "cfdi:Comprobante". */
  name: string;
  attrs: [name: string, value: string][];
  kids: Node[];
  text: string;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (text: string): string =>
  !text.includes("&")
    ? text
    : text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, number, name) => {
        if (name) return NAMED[name] ?? all;
        const code = hex ? parseInt(hex, 16) : Number(number);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      });
const local = (name: string): string => name.slice(name.indexOf(":") + 1);

/** Most files are UTF-8, some old ones say they are and are not. */
export function readText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Throws when a tag is left open, so half a file never passes as a whole invoice. */
export function parseXml(text: string): Node {
  const root: Node = { name: "", attrs: [], kids: [], text: "" };
  const open: { node: Node; tag: string }[] = [{ node: root, tag: "" }];
  const ATTR = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  const GAP = /\s*/y;
  const until = (mark: string, from: number): number => {
    const at = text.indexOf(mark, from);
    if (at < 0) throw new Error("Cut XML");
    return at;
  };
  let at = 0;
  for (;;) {
    const next = text.indexOf("<", at);
    const top = open.at(-1)!;
    if (next < 0) break;
    if (next > at && open.length > 1) top.node.text += decode(text.slice(at, next));
    if (text.startsWith("<!--", next)) at = until("-->", next) + 3;
    else if (text.startsWith("<![CDATA[", next)) {
      const end = until("]]>", next);
      top.node.text += text.slice(next + 9, end);
      at = end + 3;
    } else if (text[next + 1] === "?") at = until("?>", next) + 2;
    else if (text[next + 1] === "!") at = until(">", next) + 1;
    else if (text[next + 1] === "/") {
      const end = until(">", next);
      if (open.length < 2 || text.slice(next + 2, end).trim() !== top.tag) throw new Error("Broken XML");
      open.pop();
      at = end + 1;
    } else {
      const name = /[^\s/>]+/y;
      name.lastIndex = next + 1;
      const tag = name.exec(text)?.[0];
      if (!tag) throw new Error("Broken XML");
      const node: Node = { name: local(tag), attrs: [], kids: [], text: "" };
      at = next + 1 + tag.length;
      for (;;) {
        GAP.lastIndex = at;
        at += GAP.exec(text)![0].length;
        ATTR.lastIndex = at;
        const found = ATTR.exec(text);
        if (!found) break;
        const key = found[1];
        if (!/^xmlns(:|$)|^xsi:/.test(key)) node.attrs.push([local(key), decode((found[2] ?? found[3]).replace(/[\t\r\n]/g, " "))]);
        at = ATTR.lastIndex;
      }
      const closed = text[at] === "/";
      if (closed) at++;
      if (text[at] !== ">") throw new Error("Broken XML");
      at++;
      top.node.kids.push(node);
      if (!closed) open.push({ node, tag });
    }
  }
  if (open.length > 1 || root.kids.length !== 1) throw new Error("Cut XML");
  return root.kids[0];
}

/** An attribute by any of its names; old versions write them in small letters. */
export function attr(node: Node | undefined, ...names: string[]): string {
  if (!node) return "";
  for (const name of names) {
    const small = name.toLowerCase();
    const found = node.attrs.find(([key]) => key.toLowerCase() === small);
    if (found) return found[1].trim();
  }
  return "";
}
export const kids = (node: Node | undefined, name: string): Node[] => node?.kids.filter((kid) => kid.name === name) ?? [];
export const kid = (node: Node | undefined, ...path: string[]): Node | undefined =>
  path.reduce<Node | undefined>((now, name) => now?.kids.find((one) => one.name === name), node);
