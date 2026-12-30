import { StreamTarget, type StreamTargetChunk } from "mediabunny";

/**
 * Collects a file as a list of blobs, which the browser may keep on disk, so
 * a long video does not need its whole weight in memory. Writers go forward
 * and come back only to fill in a header.
 */
export class Parts {
  private parts: { at: number; blob: Blob }[] = [];
  private end = 0;

  write(data: BlobPart & { byteLength: number }, position: number): void {
    const stop = position + data.byteLength;
    if (position > this.end) this.parts.push({ at: this.end, blob: new Blob([new Uint8Array(position - this.end)]) });
    const next: typeof this.parts = [];
    for (const part of this.parts) {
      const last = part.at + part.blob.size;
      if (last <= position || part.at >= stop) {
        next.push(part);
        continue;
      }
      if (part.at < position) next.push({ at: part.at, blob: part.blob.slice(0, position - part.at) });
      if (last > stop) next.push({ at: stop, blob: part.blob.slice(stop - part.at) });
    }
    next.push({ at: position, blob: new Blob([data]) });
    this.parts = next.sort((a, b) => a.at - b.at);
    this.end = Math.max(this.end, stop);
  }
  blob(type: string): Blob {
    return new Blob(this.parts.map((part) => part.blob), { type });
  }
}

export function partsTarget(): { target: StreamTarget; parts: Parts } {
  const parts = new Parts();
  const writable = new WritableStream<StreamTargetChunk>({ write: ({ data, position }) => parts.write(data, position) });
  return { target: new StreamTarget(writable, { chunked: true, chunkSize: 8 * 2 ** 20 }), parts };
}
