/** Validate page-world capture entries before they reach the daemon (S-06). */
import type { ConsoleEntry, NetworkEntry } from "../contracts/types.js";

/** Validate page-world capture entries before they reach the daemon (S-06). */
export function toEntries<T extends ConsoleEntry | NetworkEntry>(raw: unknown): T[] {
  if (!Array.isArray(raw)) return [];
  const entries: T[] = [];
  for (const item of raw.slice(0, 500)) {
    const entry = toLogEntry(item);
    if (entry !== undefined) entries.push(entry as T);
  }
  return entries;
}

function toLogEntry(raw: unknown): ConsoleEntry | NetworkEntry | undefined {
  if (!isLogRecord(raw)) return undefined;
  const seq = raw.seq;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return undefined;
  return raw.method !== undefined ? toNetworkEntry(raw, seq) : toConsoleEntry(raw, seq);
}

function toConsoleEntry(raw: Record<string, unknown>, seq: number): ConsoleEntry | undefined {
  if (typeof raw.type !== "string" || typeof raw.text !== "string") return undefined;
  const url = safeLogUrl(raw.url, ["http:", "https:", "file:", "data:", "blob:"]);
  return { seq, type: raw.type.slice(0, 64), text: raw.text.slice(0, 4096), ...(url === undefined ? {} : { url }), at: atOf(raw) };
}

function toNetworkEntry(raw: Record<string, unknown>, seq: number): NetworkEntry | undefined {
  if (typeof raw.method !== "string" || typeof raw.url !== "string") return undefined;
  const url = safeLogUrl(raw.url, ["http:", "https:", "ws:", "wss:", "data:", "blob:", "file:"]);
  if (url === undefined) return undefined;
  const status = typeof raw.status === "number" && Number.isFinite(raw.status) ? raw.status : undefined;
  return {
    seq, method: raw.method.slice(0, 16), url, resourceType: typeof raw.resourceType === "string" ? raw.resourceType.slice(0, 32) : "fetch",
    ...(status === undefined ? {} : { status }), ...(typeof raw.failure === "string" ? { failure: raw.failure.slice(0, 4096) } : {}), at: atOf(raw),
  };
}

function safeLogUrl(raw: unknown, schemes: readonly string[]): string | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    return schemes.includes(new URL(raw).protocol) ? raw.slice(0, 4096) : undefined;
  } catch {
    return undefined;
  }
}

function atOf(raw: Record<string, unknown>): string {
  return typeof raw.at === "string" ? raw.at.slice(0, 64) : new Date().toISOString();
}

function isLogRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}
