/**
 * Wire contract between the browser extension and the daemon.
 *
 * The extension talks to a native-messaging host that the browser launches
 * (only for our extension ID); the host relays each message as one NDJSON
 * line over the owner-only `extension.sock`. There is no network port.
 */
import type { BindingView } from "./types.js";

/** Bumped when the extension/daemon message contract changes incompatibly. 3: the extension asks the person before a risky action. */
export const EXTENSION_PROTOCOL_VERSION = 3;

/** Native messaging host name registered with each browser. */
export const NATIVE_HOST_NAME = "com.gainratio.atc";
/** How often the native host retries reaching a daemon that is not running yet. */
export const HOST_RECONNECT_MS = 500;
/** Longest the extension waits for a navigation to finish loading (sent with each command). */
export const EXTENSION_NAVIGATION_TIMEOUT_MS = 30_000;
/** Daemon-side deadline per command: the navigation budget plus one reconnect cycle of slack. */
export const EXTENSION_COMMAND_TIMEOUT_MS = EXTENSION_NAVIGATION_TIMEOUT_MS + 10 * HOST_RECONNECT_MS;
/** How long the extension waits for the person's answer; the same number as in extension/sw/approvals.js. */
export const ANSWER_TIME_MS = 60_000;
/** Browser labels the extension may report about itself. */
export const EXTENSION_BROWSERS = ["chrome", "chromium", "brave", "edge", "firefox"] as const;
export type ExtensionBrowser = (typeof EXTENSION_BROWSERS)[number];

export const EXTENSION_ACTIONS = [
  "navigate",
  "back",
  "forward",
  "reload",
  "location",
  "screenshot",
  "page",
  "watch",
  "unwatch",
  "keepalive",
] as const;
export type ExtensionAction = (typeof EXTENSION_ACTIONS)[number];

export interface ExtensionTab {
  id: number;
  url: string;
  title: string;
  active: boolean;
}

/** Read-only workspace snapshot for the side panel; never includes page content. */
export interface ExtensionBindings {
  current: string | null;
  bindings: BindingView[];
}

export type ExtensionToDaemon =
  | { type: "hello"; browser: ExtensionBrowser; instance: string; protocol?: number; version?: string; auth?: string }
  | { type: "tabs"; tabs: ExtensionTab[] }
  | { type: "result"; id: number; ok: boolean; result?: unknown; error?: string; message?: string }
  | { type: "asking"; id: number }
  | { type: "pin"; id: number; tabId: number }
  | { type: "bindings"; id: number }
  | { type: "share"; id: number; tabId: number }
  | { type: "unshare"; id: number; context: string }
  | { type: "activate"; id: number; context: string }
  | { type: "keepalive"; id: number; context: string; enabled: boolean };

/** One step for one tab. `protocol` tells the extension what this atc understands. */
export interface ExtensionCommand {
  type: "command";
  protocol: number;
  id: number;
  tabId: number;
  action: ExtensionAction;
  payload: Record<string, unknown>;
}

/** The answer to one request from the popup or the side panel. */
export interface PanelReply extends Partial<ExtensionBindings> {
  type: "pinned" | "bindings" | "shared" | "unshared" | "activated" | "keepalive";
  id: number;
  ok: boolean;
  context?: string;
  keepAlive?: boolean;
  message?: string;
}

/** Sent by the native host itself so the extension can show whether atc is reachable. */
export interface HostToExtension {
  type: "daemon";
  connected: boolean;
}
