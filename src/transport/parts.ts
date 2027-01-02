/**
 * A browser takes at most 1 MiB in one message. A longer one, such as a file for an upload field, goes
 * to the extension in parts, one right after the other. `extension/sw/native.js` joins them again.
 */
import { MAX_OUTBOUND_FRAME_BYTES } from "./frames.js";

/** Characters in one part. Each of them takes up to 3 bytes on the way, so that a part always fits. */
const PART_CHARS = 256 * 1024;

export interface Part {
  type: "part";
  /** A piece of the message, which is JSON. */
  text: string;
  last: boolean;
}

export function inParts<T extends object>(message: T): readonly (T | Part)[] {
  const text = JSON.stringify(message);
  if (Buffer.byteLength(text) <= MAX_OUTBOUND_FRAME_BYTES) return [message];
  const count = Math.ceil(text.length / PART_CHARS);
  return Array.from({ length: count }, (_, i) => ({ type: "part", text: text.slice(i * PART_CHARS, (i + 1) * PART_CHARS), last: i === count - 1 }));
}
