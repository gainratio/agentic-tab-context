/**
 * Runtime validation of request params. Requests arrive as untrusted JSON, so
 * the static `Request` type is only a promise; these helpers enforce it and
 * fail with INVALID_ARGUMENT. Messages never echo typed values.
 */
import { AtcError } from "../contracts/errors.js";
import { KEYS, PROFILE_PATTERN } from "../contracts/patterns.js";
import { BROWSERS, type BindOptions, type BrowserName, type OpenOptions, type Target } from "../contracts/types.js";
import { TARGET_FIELDS, refuseUnknown } from "./request-fields.js";

export type Params = Record<string, unknown>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(message: string): AtcError {
  return new AtcError("INVALID_ARGUMENT", message);
}

export function optionalString(params: Params, key: string): string | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw invalid(`${key} must be a string`);
  return value;
}

export function requireString(params: Params, key: string): string {
  const value = optionalString(params, key);
  if (value === undefined) throw invalid(`${key} is required`);
  return value;
}

export function requireKey(params: Params): string {
  const key = requireString(params, "key");
  if (!KEYS.includes(key)) throw invalid(`key must be one of: ${KEYS.map((known) => JSON.stringify(known)).join(", ")}`);
  return key;
}

export function optionalBoolean(params: Params, key: string): boolean | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw invalid(`${key} must be a boolean`);
  return value;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function optionalNonNegativeInteger(params: Params, key: string): number | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (!isNonNegativeInteger(value)) throw invalid(`${key} must be a non-negative integer`);
  return value;
}

export function optionalBrowser(params: Params): BrowserName | undefined {
  const value = params.browser;
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !(BROWSERS as readonly string[]).includes(value)) {
    throw invalid(`browser must be one of: ${BROWSERS.join(", ")}`);
  }
  return value as BrowserName;
}

export function requireBrowser(params: Params): BrowserName {
  const browser = optionalBrowser(params);
  if (browser === undefined) throw invalid(`browser must be one of: ${BROWSERS.join(", ")}`);
  return browser;
}

export function parseBindOptions(params: Params): BindOptions {
  return definedOnly({
    tab: optionalString(params, "tab"),
    workspace: optionalString(params, "workspace"),
    query: optionalString(params, "query"),
    url: optionalString(params, "url"),
    title: optionalString(params, "title"),
    browser: optionalBrowser(params),
    active: optionalBoolean(params, "active"),
    use: optionalBoolean(params, "use"),
    keepAlive: optionalBoolean(params, "keepAlive"),
  });
}

/** Drop undefined fields so optional properties are absent rather than present-but-undefined. */
export function definedOnly<T extends object>(value: { [K in keyof T]: T[K] | undefined }): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** Optional workspace qualification supplied by the client request envelope. */
export function workspaceOf(params: Params): string | undefined {
  const value = params.workspace;
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** How to open a window. A hidden one has a saved profile only if it is named; otherwise it starts empty. */
export function openOptions(params: Params, env: NodeJS.ProcessEnv): OpenOptions {
  const headless = optionalBoolean(params, "headless") ?? env.ATC_HEADLESS === "1";
  const profile = optionalString(params, "profile") ?? (headless ? undefined : "default");
  if (profile !== undefined && !PROFILE_PATTERN.test(profile)) throw invalid(`profile must match ${PROFILE_PATTERN.source}`);
  return { headless, ...(profile !== undefined && { profile }) };
}

/** An atc that replaces an older background program says which one it means. */
export function assertMeansThisProcess(params: Params): void {
  const pid = optionalNonNegativeInteger(params, "pid") ?? process.pid;
  if (pid !== process.pid) throw invalid(`this is background program ${process.pid} and not ${pid}, so nothing was stopped`);
}

/** The target just as it was sent, once every field in it is known and makes sense. */
export function requireTarget(params: Params): Target {
  const target = params.target;
  if (!isRecord(target)) throw invalid("target is required");
  const { kind, nth: _nth, ...texts } = target;
  if (typeof kind !== "string" || !Object.hasOwn(TARGET_FIELDS, kind)) throw invalid(`target.kind must be one of: ${Object.keys(TARGET_FIELDS).join(", ")}`);
  refuseUnknown(target, TARGET_FIELDS[kind as Target["kind"]], `a target by ${kind}`);
  for (const field of new Set([kind, ...Object.keys(texts)])) {
    if (typeof target[field] !== "string" || target[field] === "") throw invalid(`target.${field} must be a non-empty string`);
  }
  optionalNonNegativeInteger(target, "nth");
  return target as Target;
}
