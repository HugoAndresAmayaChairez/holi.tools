import { describe, expect, it } from "vitest";
import { describe as describeDevice } from "./device";
import { cleanName, FRAME, HEAD, makeFrame, newCode, newId, onlyLink, readCode, readFrame, readMessage, showCode, showSize, showTime } from "./protocol";
import { Session, type Channel, type Note, type Transfer } from "./session";
import { memorySink, NoRoom } from "./store";

describe("codes", () => {
  it("survive being shown, typed and shared as a link", () => {
    for (let i = 0; i < 200; i++) {
      const code = newCode();
      expect(readCode(showCode(code).toLowerCase())).toBe(code);
      expect(readCode(`https://holi.tools/drop/#${code}`)).toBe(code);
    }
  });
  it("reject anything else", () => {
    for (const text of ["", "ABC", "ABCD-234O", "ABCD-23456", "https://holi.tools/drop/"]) expect(readCode(text)).toBe("");
  });
});

describe("messages from the other side", () => {
  const id = newId();
  it("are refused when a field is wrong", () => {
    const bad = [
      "{", "null", "7", '{"t":"offer"}',
      JSON.stringify({ t: "offer", id: "../../x", no: 1, name: "a", size: 1, type: "" }),
      JSON.stringify({ t: "offer", id, no: 1, name: "a", size: -1, type: "" }),
      JSON.stringify({ t: "ack", id, offset: 1.5 }),
      JSON.stringify({ t: "hello", device: { id: "x", name: "a", kind: "phone" } }),
    ];
    for (const raw of bad) expect(readMessage(raw)).toBeNull();
  });
  it("lose paths and tricks in file names", () => {
    expect(cleanName("../../etc/passwd")).toBe("passwd");
    expect(cleanName("C:\\x\\foto\u202egpj.exe")).toBe("fotogpj.exe");
    expect(cleanName("...")).toBe("archivo");
    expect(cleanName("Año nuevo 🎉.jpg")).toBe("Año nuevo 🎉.jpg");
  });
  it("only call a web address a link", () => {
    expect(onlyLink(" https://holi.tools/a ")).toBe("https://holi.tools/a");
    expect(onlyLink("javascript:alert(1)")).toBe("");
    expect(onlyLink("mira https://holi.tools")).toBe("");
  });
});

it("frames keep offsets past 4 GB", () => {
  const frame = readFrame(makeFrame(7, 9_000_000_000, new Uint8Array([1, 2])).buffer)!;
  expect([frame.no, frame.offset, ...frame.data]).toEqual([7, 9_000_000_000, 1, 2]);
  expect(readFrame(new ArrayBuffer(HEAD))).toBeNull();
});
it("sizes and times read naturally", () => {
  expect([showSize(0), showSize(1500), showSize(2_340_000), showTime(0.2), showTime(150), showTime(7260)]).toEqual(["0 B", "2 KB", "2.3 MB", "1 s", "3 min", "2 h 1 min"]);
});
it("names devices", () => {
  expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1", 5)).toEqual({ name: "iPhone", kind: "phone" });
  expect(describeDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605", 5).name).toBe("iPad");
  expect(describeDevice("Mozilla/5.0 (Windows NT 10.0) Chrome/150.0 Safari/537.36 Edg/150", 0)).toEqual({ name: "Windows · Edge", kind: "computer" });
});

/** Two joined channels that deliver in order and can be cut. */
class Wire extends EventTarget {
  readyState: RTCDataChannelState = "open";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  binaryType: BinaryType = "arraybuffer";
  other!: Wire;
  sent = 0;
  /** Cut the line after this many bytes of file data. */
  limit = Infinity;
  send(data: string | ArrayBufferView) {
    if (this.readyState !== "open") throw new Error("closed");
    const size = typeof data === "string" ? 0 : data.byteLength;
    if (size > FRAME) throw new Error("too big");
    this.bufferedAmount += size;
    this.sent += size;
    if (this.sent > this.limit) return this.close();
    const copy = typeof data === "string" ? data : (data as Uint8Array<ArrayBuffer>).slice().buffer;
    setTimeout(() => {
      this.bufferedAmount -= size;
      if (this.bufferedAmount <= this.bufferedAmountLowThreshold) this.dispatchEvent(new Event("bufferedamountlow"));
      if (this.other.readyState === "open") this.other.dispatchEvent(new MessageEvent("message", { data: copy }));
    });
  }
  close() {
    for (const end of [this, this.other]) {
      if (end.readyState === "closed") continue;
      end.readyState = "closed";
      end.dispatchEvent(new Event("close"));
    }
  }
}
function wires(limit = Infinity): [Wire, Wire] {
  const [a, b] = [new Wire(), new Wire()];
  a.other = b;
  b.other = a;
  a.limit = limit;
  return [a, b];
}
function pair(open = async () => memorySink()) {
  const make = (name: string) => {
    const seen = { transfers: new Map<string, Transfer>(), notes: [] as Note[] };
    const session = new Session({ id: newId(), name, kind: "computer" }, {
      peer: () => undefined,
      transfer: (t) => void seen.transfers.set(t.id, t),
      note: (n) => void seen.notes.push(n),
    }, open);
    return { session, ...seen };
  };
  const [a, b] = [make("a"), make("b")];
  const link = (limit?: number) => {
    const [x, y] = wires(limit);
    a.session.attach(x as unknown as Channel);
    b.session.attach(y as unknown as Channel);
    return x;
  };
  return { a, b, link };
}
const until = async (test: () => boolean) => {
  for (let i = 0; i < 1000; i++) {
    if (test()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("timeout");
};
const noise = (size: number) => Uint8Array.from({ length: size }, (_, at) => (at * 31 + (at >> 8)) & 255);
const bytes = async (blob?: Blob) => new Uint8Array(await blob!.arrayBuffer());
const states = (side: { transfers: Map<string, Transfer> }) => [...side.transfers.values()].map((t) => t.state);

describe("a session", () => {
  it("delivers several files, an empty one and a text", async () => {
    const { a, b, link } = pair();
    link();
    await until(() => a.session.online.length === 1);
    const files = [noise(3_000_001), new Uint8Array(), noise(10)];
    files.forEach((file, at) => a.session.online[0].send(`f${at}`, new Blob([file as BlobPart])));
    a.session.online[0].say("hola");
    await until(() => states(a).length === 3 && states(a).every((s) => s === "done"));
    const got = [...b.transfers.values()].sort((x, y) => x.name.localeCompare(y.name));
    for (const [at, t] of got.entries()) expect(Buffer.compare(await bytes(t.blob), files[at])).toBe(0);
    expect(b.notes.map((n) => n.text)).toEqual(["hola"]);
  });

  it("resumes a cut file where it was, byte for byte", async () => {
    const { a, b, link } = pair();
    link(9_000_000);
    await until(() => a.session.online.length === 1);
    const file = noise(12_000_000);
    a.session.online[0].send("grande", new Blob([file as BlobPart]));
    await until(() => states(a)[0] === "pause");
    const second = link();
    await until(() => states(a)[0] === "done");
    const [got] = [...b.transfers.values()];
    expect(Buffer.compare(await bytes(got.blob), file)).toBe(0);
    // What was stored before the cut did not travel again: at most 4 MB were still in the air.
    expect(second.sent).toBeLessThan(7_400_000);
    expect(b.transfers.size).toBe(1);
  });

  it("survives a second route to the same device and the loss of the first", async () => {
    const { a, b, link } = pair();
    const first = link();
    link();
    await until(() => a.session.online.length === 1 && b.session.online.length === 1);
    const file = noise(6_000_000);
    a.session.online[0].send("x", new Blob([file as BlobPart]));
    await until(() => ([...b.transfers.values()][0]?.moved ?? 0) > 500_000);
    first.close();
    await until(() => states(a)[0] === "done");
    expect(Buffer.compare(await bytes([...b.transfers.values()][0].blob), file)).toBe(0);
  });

  it("cancels from either side and carries on with the next file", async () => {
    const { a, b, link } = pair();
    link();
    await until(() => a.session.online.length === 1);
    a.session.online[0].send("uno", new Blob([noise(8_000_000) as BlobPart]));
    a.session.online[0].send("dos", new Blob([noise(100) as BlobPart]));
    await until(() => [...b.transfers.values()].some((t) => t.name === "uno" && t.state === "run"));
    b.session.online[0].cancel([...b.transfers.values()].find((t) => t.name === "uno")!);
    await until(() => states(a).join() === "stop,done");
  });

  it("says when the other side has no room", async () => {
    const { a, b, link } = pair(async () => {
      throw new NoRoom();
    });
    link();
    await until(() => a.session.online.length === 1);
    a.session.online[0].send("uno", new Blob([noise(10) as BlobPart]));
    await until(() => states(a)[0] === "full" && states(b)[0] === "full");
  });
});
