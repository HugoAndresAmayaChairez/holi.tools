/** Code 128, the bar code that shops and warehouses read. Widths of bars and spaces, one digit each. */
const PATTERNS =
  "212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232";
const pattern = (code: number) => PATTERNS.slice(code * 6, code * 6 + 6);
const STOP = "2331112";
const [TO_C, TO_B, START_B, START_C] = [99, 100, 104, 105];

/** Null when a letter has no place in the code, such as ñ or an emoji. */
export function bars(text: string): { widths: number[]; size: number } | null {
  if (!text || !/^[\x20-\x7e]+$/.test(text)) return null;
  const run = (at: number) => /^\d*/.exec(text.slice(at))![0].length;
  const codes: number[] = [];
  let pairs = run(0) >= 4 || (run(0) === text.length && text.length === 2);
  codes.push(pairs ? START_C : START_B);
  for (let at = 0; at < text.length; ) {
    const digits = run(at);
    if (pairs) {
      if (digits >= 2) {
        codes.push(Number(text.slice(at, at + 2)));
        at += 2;
        continue;
      }
      codes.push(TO_B);
      pairs = false;
    }
    // Pairs of digits take half the room, once there are enough to pay for the change.
    if (digits % 2 === 0 && digits >= (at + digits === text.length ? 4 : 6)) {
      codes.push(TO_C);
      pairs = true;
      continue;
    }
    codes.push(text.charCodeAt(at++) - 32);
  }
  codes.push(codes.reduce((sum, code, at) => sum + code * Math.max(1, at), 0) % 103);
  const widths = [...codes.map(pattern).join(""), ...STOP].map(Number);
  return { widths, size: widths.reduce((sum, wide) => sum + wide, 0) };
}
