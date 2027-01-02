/**
 * Browser native-messaging framing: each message is a 4-byte little-endian
 * length followed by that many bytes of UTF-8 JSON.
 */

/** Bounded 16 MiB cap on a single message from the browser to the host (S-25). */
export const MAX_INBOUND_FRAME_BYTES = 16 * 1024 * 1024;
/** Chrome's documented cap on a single message from the host to the browser (1 MiB). */
export const MAX_OUTBOUND_FRAME_BYTES = 1024 * 1024;
const HEADER_BYTES = 4;
/** As much of a message that is thrown away as it takes to see which command it answers. */
const START_BYTES = 100;

export function encodeFrame(value: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  if (body.length > MAX_OUTBOUND_FRAME_BYTES) {
    throw new RangeError(`native message is ${body.length} bytes; browsers accept at most ${MAX_OUTBOUND_FRAME_BYTES}`);
  }
  const header = Buffer.alloc(HEADER_BYTES);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

/** Stands for a message above the cap, which is thrown away. */
export class OversizedFrame {
  constructor(
    readonly start: string,
    readonly bytes: number,
  ) {}
}

/** Incrementally decodes frames from arbitrary stdin chunk boundaries. */
export class FrameDecoder {
  private pending = Buffer.alloc(0);
  /** Bytes of an oversized message that are still on their way. They are never kept in memory. */
  private toSkip = 0;

  /** Returns every complete message in order, with an `OversizedFrame` in place of one above the cap. */
  push(chunk: Buffer): unknown[] {
    const skipped = Math.min(this.toSkip, chunk.length);
    this.toSkip -= skipped;
    this.pending = Buffer.concat([this.pending, chunk.subarray(skipped)]);
    const messages: unknown[] = [];
    let message = this.next();
    while (message !== undefined) {
      messages.push(message);
      message = this.next();
    }
    return messages;
  }

  private next(): unknown {
    if (this.pending.length < HEADER_BYTES) return undefined;
    const length = this.pending.readUInt32LE(0);
    if (length > MAX_INBOUND_FRAME_BYTES) return this.skip(length);
    if (this.pending.length < HEADER_BYTES + length) return undefined;
    return JSON.parse(this.take(HEADER_BYTES + length).toString("utf8", HEADER_BYTES));
  }

  private skip(length: number): OversizedFrame | undefined {
    if (this.pending.length < HEADER_BYTES + START_BYTES) return undefined;
    const here = this.take(HEADER_BYTES + length);
    this.toSkip = HEADER_BYTES + length - here.length;
    return new OversizedFrame(here.toString("utf8", HEADER_BYTES, HEADER_BYTES + START_BYTES), length);
  }

  /** The next `bytes` bytes, or as many of them as have arrived. */
  private take(bytes: number): Buffer {
    const taken = this.pending.subarray(0, bytes);
    this.pending = this.pending.subarray(bytes);
    return taken;
  }
}
