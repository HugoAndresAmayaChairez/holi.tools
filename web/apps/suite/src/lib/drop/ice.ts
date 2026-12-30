/** Keeps our own address out of what we tell the others when it is meant to be hidden. */

/** The relay's address stays; ours, and the one it was reached from, do not. */
export function hideCandidate(line: string): string {
  if (!/ typ relay( |$)/.test(line)) return "";
  return line.replace(/ raddr \S+/, " raddr 0.0.0.0").replace(/ rport \d+/, " rport 0");
}
export function hideSdp(sdp: string): string {
  return sdp
    .split("\r\n")
    .map((line) => (line.startsWith("a=candidate:") ? hideCandidate(line) : line))
    .filter((line, at, all) => line || at === all.length - 1)
    .join("\r\n");
}
