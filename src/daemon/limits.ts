/**
 * Numeric safety limits that can be tuned with environment variables. Invalid
 * values fail requests explicitly instead of silently falling back.
 */
import { AtcError } from "../contracts/errors.js";

/** Default: screenshots in the ATC screenshots folder are pruned after 24 hours. */
export const DEFAULT_SCREENSHOT_TTL_MS = 24 * 60 * 60 * 1000;
/** Default: inspect/snapshot output is capped at 100,000 characters. */
export const DEFAULT_INSPECT_MAX_CHARS = 100_000;
/** Default: a destructive-action confirmation is valid for two minutes. */
export const DEFAULT_CONFIRMATION_TTL_MS = 2 * 60 * 1000;

function nonNegativeInteger(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;
  if (!/^(0|[1-9][0-9]*)$/.test(raw)) {
    throw new AtcError("INVALID_ARGUMENT", `${name} must be a non-negative integer`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new AtcError("INVALID_ARGUMENT", `${name} must be a safe non-negative integer`);
  }
  return value;
}

/** Screenshot retention TTL. `0` disables pruning. */
export function resolveScreenshotTtlMs(env: NodeJS.ProcessEnv = process.env, override?: number): number {
  if (override !== undefined) {
    if (!Number.isSafeInteger(override) || override < 0) throw new AtcError("INVALID_ARGUMENT", "screenshot TTL must be a non-negative safe integer");
    return override;
  }
  return nonNegativeInteger(env, "ATC_SCREENSHOT_TTL_MS", DEFAULT_SCREENSHOT_TTL_MS);
}

export function assertSnapshotFits(aria: string, maxChars: number): void {
  if (maxChars <= 0 || aria.length <= maxChars) return;
  throw new AtcError(
    "SNAPSHOT_TOO_LARGE",
    `page snapshot is ${aria.length} characters; the limit is ${maxChars}. Set ATC_INSPECT_MAX_CHARS to raise it.`,
    { limit: maxChars, length: aria.length },
  );
}

/** Inspect/snapshot character budget. `0` disables the budget. */
export function resolveInspectMaxChars(env: NodeJS.ProcessEnv = process.env, override?: number): number {
  if (override !== undefined) {
    if (!Number.isSafeInteger(override) || override < 0) throw new AtcError("INVALID_ARGUMENT", "inspect character budget must be a non-negative safe integer");
    return override;
  }
  return nonNegativeInteger(env, "ATC_INSPECT_MAX_CHARS", DEFAULT_INSPECT_MAX_CHARS);
}

/** Destructive-action confirmation TTL. `0` means confirmations expire immediately. */
export function resolveConfirmationTtlMs(env: NodeJS.ProcessEnv = process.env, override?: number): number {
  if (override !== undefined) {
    if (!Number.isSafeInteger(override) || override < 0) throw new AtcError("INVALID_ARGUMENT", "confirmation TTL must be a non-negative safe integer");
    return override;
  }
  return nonNegativeInteger(env, "ATC_CONFIRM_TTL_MS", DEFAULT_CONFIRMATION_TTL_MS);
}
