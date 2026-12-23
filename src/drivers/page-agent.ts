/**
 * Node-side access to the single in-page agent (`extension/page-agent.js`) and
 * the result handling both live-tab drivers (extension, macOS) share.
 */
import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AtcError, toErrorCode } from "../contracts/errors.js";
import { assertSafeUploadPath } from "../contracts/path-policy.js";
import type { ActionRisk, ActionResult, FrameView, PageState, Target, UnsupportedContent } from "../contracts/types.js";
import { describeTarget } from "./target.js";

export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PAGE_AGENT_PATH = join(PACKAGE_ROOT, "extension", "page-agent.js");

export type ActAction = "click" | "type" | "select";

export type PageOp =
  | { op: "inspect"; maxChars?: number }
  | { op: "watch" }
  | { op: "unwatch" }
  | { op: "keepalive" }
  | { op: "logs"; kind: "console" | "network"; since: number }
  | { op: "act"; action: ActAction; target: Target; label: string; value?: string }
  | { op: "press"; key: string }
  | { op: "upload"; target: Target; label: string; files: ReadonlyArray<{ name: string; type: string; base64: string }> }
  | { op: "risk"; action: "click" | "type" | "select" | "press" | "upload" | "navigate"; target?: Target; label?: string; key?: string; url?: string }
  | { op: "signature" };

let cachedSource: string | undefined;

/** A self-contained script expression that runs `op` and evaluates to its JSON result. */
export function pageExpression(op: PageOp): string {
  cachedSource ??= ["page-agent-watch.js", "page-agent-actions.js", "page-agent-snapshot.js", "page-agent.js"].map((file) => readFileSync(join(PACKAGE_ROOT, "extension", file), "utf8")).join("\n");
  return `${cachedSource}\n;JSON.stringify(globalThis.__atcAgent.run(${JSON.stringify(op)}))`;
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  json: "application/json",
  txt: "text/plain",
  csv: "text/csv",
};

/** Read one local file for a file-input upload, with path policy and hard size cap. */
export function uploadOp(target: Target, path: string, env: NodeJS.ProcessEnv = process.env): PageOp {
  const safePath = assertSafeUploadPath(path, env);
  const info = statSync(safePath);
  if (!info.isFile() || info.size > MAX_UPLOAD_BYTES) {
    throw new AtcError("INVALID_ARGUMENT", `upload file must be a regular file no larger than ${MAX_UPLOAD_BYTES} bytes`);
  }
  const name = basename(safePath);
  const extension = name.includes(".") ? name.split(".").at(-1)?.toLowerCase() : undefined;
  return {
    op: "upload",
    target,
    label: describeTarget(target),
    files: [{ name, type: (extension && MIME[extension]) ?? "application/octet-stream", base64: readFileSync(safePath).toString("base64") }],
  };
}

export function actOp(action: ActAction, target: Target, value?: string): PageOp {
  const op: PageOp = { op: "act", action, target, label: describeTarget(target) };
  return value === undefined ? op : { ...op, value };
}

interface RawAct {
  ok?: unknown;
  error?: unknown;
  message?: unknown;
  matched?: unknown;
}

/** Turn the agent's act result into an ActionResult or a typed error. */
export function toActionResult(raw: unknown): ActionResult {
  const result = (typeof raw === "object" && raw !== null ? raw : {}) as RawAct;
  if (result.ok === true) return { matched: 1 };
  const message = typeof result.message === "string" ? result.message : "the page action failed";
  const details = typeof result.matched === "number" ? { matched: result.matched } : {};
  throw new AtcError(toErrorCode(result.error), message, details);
}

export interface PageSignature {
  url: string;
  title: string;
  dom?: string;
}

export function toActionRisk(raw: unknown): ActionRisk {
  const result = (typeof raw === "object" && raw !== null ? raw : {}) as { ok?: unknown; error?: unknown; message?: unknown; matched?: unknown; risk?: unknown; summary?: unknown };
  if (result.ok !== true) {
    const message = typeof result.message === "string" ? result.message : "the page action risk check failed";
    const details = typeof result.matched === "number" ? { matched: result.matched } : {};
    throw new AtcError(toErrorCode(result.error), message, details);
  }
  const risk = result.risk === "commit" || result.risk === "input" ? result.risk : "read";
  const summary = typeof result.summary === "string" && result.summary !== "" ? result.summary.slice(0, 240) : "action";
  return { risk, summary };
}

export function toPageSignature(raw: unknown): PageSignature {
  const value = (typeof raw === "object" && raw !== null ? raw : {}) as { url?: unknown; title?: unknown; dom?: unknown };
  return {
    url: String(value.url ?? ""),
    title: String(value.title ?? ""),
    ...(typeof value.dom === "string" ? { dom: value.dom } : {}),
  };
}

export function toPageState(raw: unknown): PageState {
  const state = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<PageState> & {
    ok?: unknown;
    error?: unknown;
    message?: unknown;
    length?: unknown;
    limit?: unknown;
  };
  if (state.ok === false) throw pageStateError(state);
  return {
    url: String(state.url ?? ""),
    title: String(state.title ?? ""),
    aria: String(state.aria ?? ""),
    provenance: "untrusted-page",
    ...frameMetadata(state),
  };
}

function frameMetadata(state: Partial<PageState>): Pick<PageState, "frames" | "unsupported"> {
  return { frames: toFrames(state.frames), unsupported: toUnsupported(state.unsupported) };
}

function toFrames(raw: unknown): FrameView[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 100).flatMap((item) => {
    const frame = (typeof item === "object" && item !== null ? item : {}) as Partial<FrameView>;
    return [{ url: String(frame.url ?? "").slice(0, 500), title: String(frame.title ?? "").slice(0, 240), supported: frame.supported === true, ...(typeof frame.reason === "string" ? { reason: frame.reason.slice(0, 80) } : {}) }];
  });
}

function toUnsupported(raw: unknown): UnsupportedContent[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 100).flatMap((item) => {
    const entry = (typeof item === "object" && item !== null ? item : {}) as Partial<UnsupportedContent>;
    return [{ kind: String(entry.kind ?? "unknown").slice(0, 80), ...(typeof entry.detail === "string" ? { detail: entry.detail.slice(0, 500) } : {}) }];
  });
}

interface RejectedPageState {
  error?: unknown;
  message?: unknown;
  length?: unknown;
  limit?: unknown;
}

function pageStateError(state: RejectedPageState): AtcError {
  const details: Record<string, unknown> = {};
  if (typeof state.length === "number") details.length = state.length;
  if (typeof state.limit === "number") details.limit = state.limit;
  const message = typeof state.message === "string" ? state.message : "the page snapshot was rejected";
  return new AtcError(toErrorCode(state.error), message, details);
}


export { toEntries } from "./log-entries.js";
