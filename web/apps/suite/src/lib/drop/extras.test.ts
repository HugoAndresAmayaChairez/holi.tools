import { describe, expect, it } from "vitest";
import { hideCandidate, hideSdp } from "./ice";
import { changeOf, follow, Joiner, Note, split, type NotePart } from "./note";
import { newId, readMessage } from "./protocol";

describe("a hidden address", () => {
  const relay = "candidate:1 1 udp 41885695 104.30.1.2 50000 typ relay raddr 189.203.10.20 rport 61234 generation 0";
  it("keeps only the relay's own address", () => {
    expect(hideCandidate(relay)).toBe("candidate:1 1 udp 41885695 104.30.1.2 50000 typ relay raddr 0.0.0.0 rport 0 generation 0");
    expect(hideCandidate("candidate:2 1 udp 2122 192.168.1.4 5000 typ host generation 0")).toBe("");
    expect(hideCandidate("candidate:3 1 udp 1686 189.203.10.20 5000 typ srflx raddr 192.168.1.4 rport 5000")).toBe("");
  });
  it("leaves no trace in the description", () => {
    const sdp = ["v=0", "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "a=candidate:2 1 udp 2122 192.168.1.4 5000 typ host", `a=${relay}`, "a=mid:0", ""].join("\r\n");
    const clean = hideSdp(sdp);
    expect(clean).not.toMatch(/192\.168|189\.203/);
    expect(clean).toContain("104.30.1.2");
    expect(clean.endsWith("a=mid:0\r\n")).toBe(true);
  });
});

it("screen and note messages are refused when a field is wrong", () => {
  const id = newId();
  const bad = [
    { t: "watch", id, screen: "x", on: true },
    { t: "rtc", id },
    { t: "rtc", id, sdp: { type: "rollback", sdp: "" } },
    { t: "rtc", id, ice: { candidate: "a" } },
    { t: "note", id, part: 1, parts: 1, data: "" },
    { t: "note", id, part: 0, parts: 9999, data: "" },
  ];
  for (const one of bad) expect(readMessage(JSON.stringify(one))).toBeNull();
  expect(readMessage(JSON.stringify({ t: "rtc", id, ice: { candidate: "a", sdpMid: "0", sdpMLineIndex: 0, extra: 1 } }))).toEqual({ t: "rtc", id, ice: { candidate: "a", sdpMid: "0", sdpMLineIndex: 0 } });
});

/** No half of an emoji on its own. */
const whole = (text: string) => !/\p{Surrogate}/u.test(text);

describe("shared notes", () => {
  it("find the stretch that changed, with emojis whole", () => {
    const pairs = [["", "hola"], ["hola", ""], ["aaa", "aa"], ["a😀b", "a😁b"], ["😀", "😀😀"], ["uno dos", "uno y dos"], ["😀😁", "😁"]];
    for (const [before, after] of pairs) {
      const { at, gone, add } = changeOf(before, after);
      expect(before.slice(0, at) + add + before.slice(at + gone)).toBe(after);
      expect(whole(add)).toBe(true);
      expect(whole(before.slice(at, at + gone))).toBe(true);
    }
  });
  it("keep the cursor on its word", () => {
    expect(follow(5, { at: 0, gone: 0, add: "ab" })).toBe(7);
    expect(follow(5, { at: 6, gone: 0, add: "ab" })).toBe(5);
    expect(follow(5, { at: 3, gone: 4, add: "x" })).toBe(4);
  });
  it("travel in parts and refuse broken ones", () => {
    const update = Uint8Array.from({ length: 100_000 }, (_, at) => at & 255);
    const parts = split(update);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(readMessage(JSON.stringify(part))).toEqual(part);
    const joiner = new Joiner();
    expect(joiner.add(parts[1])).toBeNull();
    expect(parts.map((part) => joiner.add(part)).at(-1)).toEqual(update);
    expect(new Joiner().add({ ...split(new Uint8Array(3))[0], data: "%" })).toBeNull();
  });
  it("end up equal however people write, also after a cut", async () => {
    const sent: NotePart[][][] = [[], [], []];
    const all: Note[] = [];
    for (let who = 0; who < 3; who++) all.push(await Note.open((parts) => sent[who].push(parts), () => undefined));
    const give = (to: number, parts: NotePart[]) => {
      const joiner = new Joiner();
      for (const part of parts) {
        const update = joiner.add(part);
        if (update) all[to].read(update);
      }
    };
    let seed = 7;
    const dice = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    for (let round = 0; round < 300; round++) {
      const who = dice(3);
      const before = all[who].text;
      const at = dice(before.length + 1);
      const after = before.slice(0, at) + ["a", "Ñ", "hola ", "\n"][dice(4)] + before.slice(at + dice(3));
      all[who].write(changeOf(before, after));
      expect(all[who].text).toBe(after);
      const queue = sent[who].splice(0);
      // Some changes never arrive: the full state sent on return makes up for them.
      for (let to = 0; to < 3; to++) if (to !== who && dice(4)) queue.forEach((parts) => give(to, parts));
    }
    for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) if (from !== to) give(to, all[from].whole());
    for (let from = 0; from < 3; from++) for (let to = 0; to < 3; to++) if (from !== to) give(to, all[from].whole());
    expect(all[1].text).toBe(all[0].text);
    expect(all[2].text).toBe(all[0].text);
    expect(all[0].text.length).toBeGreaterThan(100);
  });
  it("undo only takes back what this person wrote", async () => {
    const mine = await Note.open(() => undefined, () => undefined);
    const theirs = await Note.open((parts) => mine.read(new Joiner().add(parts[0])!), () => undefined);
    mine.write({ at: 0, gone: 0, add: "yo " });
    theirs.write({ at: 0, gone: 0, add: "otro " });
    mine.undo();
    expect(mine.text).toBe("otro ");
    mine.read(new Uint8Array([9, 9, 9]));
    expect(mine.text).toBe("otro ");
  });
});
