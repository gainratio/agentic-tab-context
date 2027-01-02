/**
 * CLI <-> daemon wire protocol: newline-delimited JSON over a Unix domain socket
 * at `${ATC_HOME}/daemon.sock`. One request line, one response line.
 */
import type { ErrorCode } from "./errors.js";
import type { BindOptions, BindingFilter, BrowserName, KeepAliveMode, Target } from "./types.js";

/** `context` omitted => the daemon uses the current context (see `use`). */
export type Request =
  | { method: "open"; params: { browser: BrowserName; profile?: string; headless?: boolean; use?: boolean } }
  | { method: "tabs"; params: { browser?: BrowserName; query?: string; active?: boolean } }
  | { method: "bind"; params: BindOptions }
  | { method: "bindings"; params: BindingFilter }
  | { method: "list"; params: Record<string, never> }
  | { method: "use"; params: { context: string } }
  | { method: "current"; params: Record<string, never> }
  | { method: "close"; params: { context?: string } }
  | { method: "goto"; params: { context?: string; url: string } }
  | { method: "back" | "forward" | "reload"; params: { context?: string } }
  | { method: "inspect"; params: { context?: string } }
  | { method: "screenshot"; params: { context?: string; out?: string; fullPage?: boolean; redact?: boolean; allowOutside?: boolean } }
  | { method: "console" | "network"; params: { context?: string; since?: number } }
  | { method: "click"; params: { context?: string; each?: boolean; target: Target } }
  | { method: "type" | "select"; params: { context?: string; each?: boolean; target: Target; value: string } }
  | { method: "press"; params: { context?: string; each?: boolean; key: string } }
  | { method: "upload"; params: { context?: string; each?: boolean; target: Target; file: string } }
  | { method: "keepalive"; params: { context?: string; mode?: KeepAliveMode } }
  | { method: "audit"; params: { limit?: number } }
  | { method: "doctor"; params: Record<string, never> }
  | { method: "ping"; params: Record<string, never> }
  /** With a `pid`, only the background program with that process id stops. */
  | { method: "shutdown"; params: { pid?: number } };

export type Method = Request["method"];

export interface RequestEnvelope {
  id: number;
  request: Request;
  /** Per-install daemon token; absent in direct in-process tests. */
  auth?: string;
  /** Optional client workspace (`ATC_WORKSPACE`) used to scope shared-tab operations. */
  workspace?: string;
  /** This client can read `NoticeEnvelope` lines before the response. Older ones can't. */
  notices?: true;
}

export type OkResponse = { ok: true } & Record<string, unknown>;
export interface ErrorResponse {
  ok: false;
  error: ErrorCode;
  message: string;
  [key: string]: unknown;
}
export type Response = OkResponse | ErrorResponse;

export interface ResponseEnvelope {
  id: number;
  response: Response;
}

/** A line for the person at the command line while the request still runs. */
export interface NoticeEnvelope {
  id: number;
  notice: string;
}

/** Paths derived from ATC_HOME (default: ~/.atc). */
export interface Paths {
  home: string;
  /** CLI <-> daemon socket. */
  socket: string;
  /** Native messaging host <-> daemon socket (browser extension traffic). */
  extensionSocket: string;
  state: string;
  /** Per-install IPC authentication token (owner-only). */
  token: string;
  profiles: string;
  screenshots: string;
  daemonLog: string;
  /** Sanitized append-only audit trail for shared-tab and action operations. */
  auditLog: string;
  /** Launcher script the browser runs for native messaging. */
  nativeHost: string;
  /** There after `atc shutdown`, until the next command. */
  stopped: string;
}
