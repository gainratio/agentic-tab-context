/**
 * Node-side access to the single in-page agent (`extension/page-agent.js`) and
 * the handling of its results.
 */
import { type Stats, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AtcError, toErrorCode } from "../contracts/errors.js";
import { assertSafeUploadPath } from "../contracts/path-policy.js";
import type { ActionResult, ControlView, FrameView, PageState, Target, UnsupportedContent } from "../contracts/types.js";
import { describeTarget } from "./target.js";

export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const EXTENSION_DIR = join(PACKAGE_ROOT, "extension");
const { PAGE_FILES } = (await import(pathToFileURL(join(EXTENSION_DIR, "sw", "page-files.js")).href)) as { PAGE_FILES: readonly string[] };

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
  | { op: "unsaved" }
  | { op: "mask"; all: boolean }
  | { op: "unmask" }
  | { op: "signature" };

let cachedSource: string | undefined;

/** The in-page code as one script. */
export function pageSource(): string {
  cachedSource ??= PAGE_FILES.map((file) => readFileSync(join(EXTENSION_DIR, file), "utf8")).join("\n");
  return cachedSource;
}

/** A self-contained script expression that runs `op` and evaluates to its JSON result. */
export function pageExpression(op: PageOp): string {
  return `${pageSource()}\n;JSON.stringify(globalThis.__atcAgent.run(${JSON.stringify(op)}))`;
}

const MIB = 1024 * 1024;
/** A file travels inside a message, and is held in memory on the way. */
const MAX_UPLOAD_BYTES = 8 * MIB;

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

function whyNotUploaded(file: Stats | undefined): string | undefined {
  if (file === undefined) return "doesn't exist";
  if (!file.isFile()) return "isn't a file; to upload a folder, pack it into one file first";
  if (file.size > MAX_UPLOAD_BYTES) return `has ${file.size} bytes, and a shared tab takes files of up to ${MAX_UPLOAD_BYTES / MIB} MiB`;
  return undefined;
}

/** Read one local file for a file-input upload, with path policy and hard size cap. */
export function uploadOp(target: Target, path: string, env: NodeJS.ProcessEnv = process.env): PageOp {
  const safePath = assertSafeUploadPath(path, env);
  const problem = whyNotUploaded(statSync(safePath, { throwIfNoEntry: false }));
  if (problem !== undefined) throw new AtcError("INVALID_ARGUMENT", `${safePath} ${problem}`);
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
  approved?: unknown;
  control?: unknown;
  error?: unknown;
  message?: unknown;
  matched?: unknown;
}

/** Turn the agent's act result into an ActionResult or a typed error. */
export function toActionResult(raw: unknown): ActionResult {
  const result = (typeof raw === "object" && raw !== null ? raw : {}) as RawAct;
  if (result.ok === true) return { matched: 1, ...toControl(result.control), ...(result.approved === true ? { approved: true } : {}) };
  const message = typeof result.message === "string" ? result.message : "the page action failed";
  const details = typeof result.matched === "number" ? { matched: result.matched } : {};
  throw new AtcError(toErrorCode(result.error), message, details);
}

function toControl(raw: unknown): Pick<ActionResult, "control"> {
  if (typeof raw !== "object" || raw === null) return {};
  const { role, name, row } = raw as Partial<Record<keyof ControlView, unknown>>;
  return { control: { role: String(role ?? ""), name: String(name ?? ""), ...(typeof row === "string" ? { row } : {}) } };
}

export interface PageSignature {
  url: string;
  title: string;
  dom?: string;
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
