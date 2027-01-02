/**
 * Sanitized, append-only audit trail for shared-tab, binding, and action
 * operations (S-12/S-13). It intentionally records identifiers, outcomes and the
 * target that was asked for, never typed values, what the page shows, or raw URLs.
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
  | "action";

export interface AuditEntry {
  at: string;
  workspaceId: string;
  event: AuditEvent;
  context?: string;
  method?: string;
  outcome?: string;
  host?: string;
  source?: string;
  target?: string;
  effect?: string;
  /** The person allowed this action in their browser. */
  approved?: true;
}

const MAX_FIELDS = 240;
/** Entries in one answer, unless fewer are asked for, and the most there can be. */
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 1000;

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
  read(limit = DEFAULT_LIMIT): AuditEntry[] {
    const newestFirst = (readRaw(this.path) ?? "").trimEnd().split("\n").reverse();
    return newestFirst.slice(0, Math.min(limit, MAX_LIMIT)).map(parseEntry).filter((entry): entry is AuditEntry => entry !== undefined);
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

const FIELDS = ["context", "method", "outcome", "host", "source", "target", "effect"] as const;

function sanitize(entry: Omit<AuditEntry, "at">): Omit<AuditEntry, "at"> {
  const out: Omit<AuditEntry, "at"> = { workspaceId: clean(entry.workspaceId) || "default", event: entry.event };
  for (const field of FIELDS) {
    const value = entry[field];
    if (value !== undefined) out[field] = clean(value);
  }
  if (entry.approved === true) out.approved = true;
  return out;
}

function clean(value: string): string {
  return redactText(value).slice(0, MAX_FIELDS);
}
