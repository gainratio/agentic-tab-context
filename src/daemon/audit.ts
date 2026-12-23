/**
 * Sanitized, append-only audit trail for shared-tab, binding, confirmation, and
 * action operations (S-12/S-13). It intentionally records identifiers and
 * risk/outcome metadata, never typed values, page text, or raw URLs.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { redactText } from "./redaction.js";

export type AuditEvent =
  | "share"
  | "unshare"
  | "bind"
  | "open"
  | "activate"
  | "close"
  | "confirmation_required"
  | "confirm"
  | "deny"
  | "action";

export interface AuditEntry {
  at: string;
  workspaceId: string;
  event: AuditEvent;
  context?: string;
  method?: string;
  risk?: string;
  outcome?: string;
  host?: string;
  source?: string;
  confirmation?: string;
  target?: string;
  effect?: string;
}

const MAX_FIELDS = 240;

export class AuditTrail {
  constructor(
    private readonly path: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  record(entry: Omit<AuditEntry, "at">): void {
    const line: AuditEntry = { at: this.now().toISOString(), ...sanitize(entry) };
    try {
      mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
      appendFileSync(this.path, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    } catch {
      // Audit logging must never take down the daemon.
    }
  }

  /** Most recent entries first, bounded by `limit`. */
  read(limit = 100): AuditEntry[] {
    const text = readRaw(this.path);
    if (text === undefined) return [];
    const lines = text.split("\n").slice(-Math.max(1, Math.min(limit, 1000)));
    return lines.map(parseEntry).filter((entry): entry is AuditEntry => entry !== undefined).reverse();
  }
}

function readRaw(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function parseEntry(line: string): AuditEntry | undefined {
  try {
    const parsed = JSON.parse(line) as AuditEntry;
    return typeof parsed?.at === "string" && typeof parsed?.event === "string" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const FIELDS = ["context", "method", "risk", "outcome", "host", "source", "confirmation", "target", "effect"] as const;

function sanitize(entry: Omit<AuditEntry, "at">): Omit<AuditEntry, "at"> {
  const out: Omit<AuditEntry, "at"> = { workspaceId: clean(entry.workspaceId) || "default", event: entry.event };
  for (const field of FIELDS) {
    const value = entry[field];
    if (value !== undefined) out[field] = clean(value);
  }
  return out;
}

function clean(value: string): string {
  return redactText(value).slice(0, MAX_FIELDS);
}
