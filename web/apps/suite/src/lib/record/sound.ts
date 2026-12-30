/** Mixing, on plain numbers so it can be tested without a browser. */
export const RATE = 48_000;

export interface Block {
  at: number;
  rate: number;
  left: Float32Array;
  right: Float32Array;
}

/** Reads one track from start to end and adds it to a mix. */
export class Feed {
  private block: Block | null = null;
  private next = 0;
  private over = false;
  constructor(private blocks: AsyncIterator<Block>, private gain: number) {}

  private async pull(): Promise<void> {
    const { value, done } = await this.blocks.next();
    if (done) {
      this.over = true;
      this.block = null;
      return;
    }
    const block = value as Block;
    // WebM rounds times to the millisecond. Blocks that belong together are glued, or every seam would click.
    if (this.block && Math.abs(block.at - this.next) < 0.02) block.at = this.next;
    this.next = block.at + block.left.length / block.rate;
    this.block = block;
  }
  /** Add the sound from second `from` on to both sides. */
  async mix(left: Float32Array, right: Float32Array, from: number): Promise<void> {
    if (!this.block && !this.over) await this.pull();
    for (let i = 0; i < left.length; ) {
      const time = from + i / RATE;
      while (this.block && time >= this.next - 1e-7) await this.pull();
      if (!this.block) return;
      const { at, rate, left: l, right: r } = this.block;
      if (time < at - 1e-7) {
        i = Math.max(i + 1, Math.min(left.length, Math.ceil((at - from) * RATE - 1e-3)));
        continue;
      }
      const start = Math.max(0, (time - at) * rate);
      const step = rate / RATE;
      const many = Math.max(1, Math.min(left.length - i, Math.ceil((l.length - start) / step - 1e-4)));
      for (let n = 0; n < many; n++) {
        const place = start + n * step;
        const a = Math.min(l.length - 1, Math.floor(place + 1e-4));
        const b = Math.min(l.length - 1, a + 1);
        const part = Math.max(0, place - a);
        left[i + n] += (l[a] + (l[b] - l[a]) * part) * this.gain;
        right[i + n] += (r[a] + (r[b] - r[a]) * part) * this.gain;
      }
      i += many;
    }
  }
}

/** Louder than full scale would crackle: bend the last bit instead of cutting it. */
export function soften(samples: Float32Array): void {
  for (let i = 0; i < samples.length; i++) {
    const loud = Math.abs(samples[i]);
    if (loud > 0.8) samples[i] = Math.sign(samples[i]) * (0.8 + 0.2 * Math.tanh((loud - 0.8) / 0.2));
  }
}
/** A few milliseconds of fade so that a cut does not click. */
export function fade(samples: Float32Array, at: number, total: number, edge = 192): void {
  for (let i = 0; i < samples.length; i++) {
    const place = Math.min(at + i, total - 1 - at - i);
    if (place < edge) samples[i] *= Math.max(0, place) / edge;
  }
}
