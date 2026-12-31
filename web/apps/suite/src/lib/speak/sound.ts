export const HEADER = 44;

/** One channel of 16 bits, with silence at the end. The browser can move it from memory to disk. */
export function wav(sound: Float32Array, rest: number, rate: number): Blob {
  const samples = new Int16Array(sound.length + rest);
  for (let i = 0; i < sound.length; i++) samples[i] = Math.max(-1, Math.min(1, sound[i])) * 32767;
  return new Blob([header(samples.byteLength, rate), samples], { type: "audio/wav" });
}
export function header(bytes: number, rate: number): ArrayBuffer {
  const head = new DataView(new ArrayBuffer(HEADER));
  const word = (at: number, text: string) => [...text].forEach((letter, i) => head.setUint8(at + i, letter.charCodeAt(0)));
  word(0, "RIFF");
  head.setUint32(4, 36 + bytes, true);
  word(8, "WAVEfmt ");
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, rate, true);
  head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  word(36, "data");
  head.setUint32(40, bytes, true);
  return head.buffer as ArrayBuffer;
}
