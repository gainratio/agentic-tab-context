/** Log entry shaping shared by the daemon's console/network responses. */
import { truncateLogEntry, trimLogBuffer } from "../drivers/playwright/logs.js";
import { redactText, redactUrl } from "./redaction.js";

export function redactEntries<T extends { seq: number }>(entries: readonly T[]): Array<Record<string, unknown>> {
  const shaped = entries.map((entry) => {
    const raw = entry as Record<string, unknown>;
    const redacted = {
      ...raw,
      ...(typeof raw.text === "string" ? { text: redactText(raw.text) } : {}),
      ...(typeof raw.url === "string" ? { url: redactUrl(raw.url) } : {}),
      ...(typeof raw.failure === "string" ? { failure: redactText(raw.failure) } : {}),
    };
    return truncateLogEntry(redacted as T) as Record<string, unknown>;
  });
  trimLogBuffer(shaped);
  return shaped;
}
