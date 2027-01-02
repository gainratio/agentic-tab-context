/**
 * One connected browser extension instance (one browser profile), as seen
 * through its native-messaging host. Owns that instance's tab list and the
 * commands in flight to it.
 */
import type { Socket } from "node:net";
import { AtcError, toErrorCode } from "../../contracts/errors.js";
import {
  ANSWER_TIME_MS, EXTENSION_COMMAND_TIMEOUT_MS, EXTENSION_NAVIGATION_TIMEOUT_MS, EXTENSION_PROTOCOL_VERSION,
  type ExtensionAction, type ExtensionBindings, type ExtensionBrowser, type ExtensionCommand, type ExtensionTab, type ExtensionToDaemon, type PanelReply,
} from "../../contracts/extension.js";
import type { LiveTab } from "../../contracts/types.js";
import { MAX_INBOUND_FRAME_BYTES } from "../../transport/frames.js";
import { readLines, writeLine } from "../../transport/lines.js";
import { type Notice, currentNotice } from "../../transport/notices.js";
import { inParts } from "../../transport/parts.js";
import type { PageOp } from "../page-agent.js";
import { parseExtensionMessage } from "./messages.js";

/** Bounded 16 MiB cap on one extension-to-host message (S-25). */
export const MAX_EXTENSION_LINE_BYTES = MAX_INBOUND_FRAME_BYTES;
const BROWSER_NAMES: Readonly<Record<ExtensionBrowser, string>> = { chrome: "Chrome", chromium: "Chromium", brave: "Brave", edge: "Edge", firefox: "Firefox" };
/** Since this version the extension asks the person before a risky action. An older one would just do it. */
const ASKS_SINCE_PROTOCOL = 3;
/** Commands and page steps that change nothing on the page. */
const READS: ReadonlySet<unknown> = new Set(["location", "screenshot", "watch", "unwatch", "keepalive", "inspect", "logs", "signature"]);

interface Pending {
  action: ExtensionAction;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: NodeJS.Timeout;
  /** Tells whoever waits for this command something before it is done. */
  notice: Notice | undefined;
}

export interface ConnectionEvents {
  onIdentified: (connection: ExtensionConnection) => void;
  onTabs: (connection: ExtensionConnection) => void;
  onPin: (tabId: string) => Promise<string>;
  /** Side-panel workspace snapshot; never includes page content. */
  onBindings: () => Promise<ExtensionBindings>;
  /** User-initiated share of one of this browser's tabs: no active change, sensitive URLs allowed. */
  onShare: (tabId: string) => Promise<string>;
  onUnshare: (context: string) => Promise<void>;
  onActivate: (context: string) => Promise<void>;
  onKeepAlive: (context: string, enabled: boolean) => Promise<boolean>;
  authToken?: () => string | undefined;
}

export class ExtensionConnection {
  key = "";
  browser: ExtensionBrowser = "chrome";
  tabs: LiveTab[] = [];
  protocol = 1;
  version = "";
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(
    private readonly socket: Socket,
    private readonly events: ConnectionEvents,
  ) {
    readLines(socket, MAX_EXTENSION_LINE_BYTES, { onLine: (line) => this.receive(line), onOverflow: () => socket.destroy() });
    socket.on("close", () => this.rejectAll());
  }

  tabId(rawTabId: number): string {
    return `ext:${this.key}:${String(rawTabId)}`;
  }

  dispatch(rawTabId: number, action: ExtensionAction, payload: Record<string, unknown>): Promise<unknown> {
    if (this.protocol < ASKS_SINCE_PROTOCOL && !READS.has(stepOf(action, payload))) return Promise.reject(this.tooOld());
    const id = this.nextId++;
    const command: ExtensionCommand = {
      type: "command", protocol: EXTENSION_PROTOCOL_VERSION, id, tabId: rawTabId, action,
      payload: { ...payload, timeoutMs: EXTENSION_NAVIGATION_TIMEOUT_MS },
    };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { action, resolve, reject, timer: this.deadline(id, EXTENSION_COMMAND_TIMEOUT_MS), notice: currentNotice() });
      this.send(command);
    });
  }

  private send(message: ExtensionCommand | PanelReply): void {
    for (const part of inParts(message)) writeLine(this.socket, part);
  }

  private tooOld(): AtcError {
    const message = `the Tab Context extension in ${BROWSER_NAMES[this.browser]} is older than this atc and can't ask the person first, so atc only reads there; ` +
      "ask them to update the extension: open the browser's extensions page, turn on Developer mode and click Update";
    return new AtcError("UNSUPPORTED_ACTION", message);
  }

  private receive(line: string): void {
    const message = parseExtensionMessage(line);
    if (message === undefined) return;
    if (message.type === "hello") this.identify(message);
    else if (this.key === "") return;
    else if (message.type === "tabs") this.updateTabs(message.tabs);
    else if (message.type === "asking") this.personAsked(message.id);
    else if (message.type === "result") this.complete(message);
    else void this.reply(message);
  }

  private identify({ browser, instance, protocol, version, auth }: Extract<ExtensionToDaemon, { type: "hello" }>): void {
    const expected = this.events.authToken?.();
    if (expected !== undefined && auth !== expected) { this.socket.destroy(); return; }
    this.browser = browser;
    this.protocol = protocol ?? 1;
    this.version = version ?? "";
    this.key = `${browser}-${instance}`;
    this.events.onIdentified(this);
  }

  private updateTabs(tabs: ExtensionTab[]): void {
    this.tabs = tabs.map(({ id, url, title, active }) => ({ tabId: this.tabId(id), browser: this.browser, source: "extension", url, title, active }));
    this.events.onTabs(this);
  }

  /** The person is being asked: give them their time, and say at the command line where to look. */
  private personAsked(id: number): void {
    const entry = this.pending.get(id);
    if (entry === undefined) return;
    clearTimeout(entry.timer);
    entry.timer = this.deadline(id, ANSWER_TIME_MS + EXTENSION_COMMAND_TIMEOUT_MS);
    entry.notice?.(`Waiting for you: click the Tab Context icon in ${BROWSER_NAMES[this.browser]}. If you don't see it, look behind the puzzle piece.`);
  }

  private complete(message: Extract<ExtensionToDaemon, { type: "result" }>): void {
    this.settle(message.id, (entry) => {
      if (message.ok) entry.resolve(message.result);
      else entry.reject(new AtcError(toErrorCode(message.error), message.message ?? "browser extension reported an error"));
    });
  }

  /** Answer the popup or the side panel. A request that fails must not take down the connection. */
  private async reply(request: PanelRequest): Promise<void> {
    const { id } = request;
    const type = REPLY_TYPES[request.type];
    try {
      this.send({ type, id, ok: true, ...(await this.carryOut(request)) });
    } catch (error) {
      const empty = request.type === "bindings" ? { current: null, bindings: [] } : {};
      this.send({ type, id, ok: false, ...empty, message: errorMessage(error) });
    }
  }

  private async carryOut(request: PanelRequest): Promise<Partial<PanelReply>> {
    const { events } = this;
    if (request.type === "bindings") return events.onBindings();
    if (request.type === "pin") return { context: await events.onPin(this.tabId(request.tabId)) };
    if (request.type === "share") return { context: await events.onShare(this.tabId(request.tabId)) };
    const { context } = request;
    if (request.type === "keepalive") return { context, keepAlive: await events.onKeepAlive(context, request.enabled) };
    await (request.type === "unshare" ? events.onUnshare(context) : events.onActivate(context));
    return { context };
  }

  private deadline(id: number, ms: number): NodeJS.Timeout {
    return setTimeout(() => this.settle(id, ({ action, reject }) => {
      reject(new AtcError("TIMEOUT", `browser extension did not finish "${action}" in ${ms} ms`));
    }), ms);
  }

  private settle(id: number, outcome: (entry: Pending) => void): void {
    const entry = this.pending.get(id);
    if (entry === undefined) return;
    clearTimeout(entry.timer);
    this.pending.delete(id);
    outcome(entry);
  }

  private rejectAll(): void {
    for (const id of [...this.pending.keys()]) {
      this.settle(id, ({ reject }) => reject(new AtcError("ACTION_FAILED", "browser extension disconnected mid-command")));
    }
  }
}

function stepOf(action: ExtensionAction, payload: Record<string, unknown>): unknown {
  return action === "page" ? (payload.op as PageOp | undefined)?.op : action;
}

/** What the popup and the side panel can ask for. */
type PanelRequest = Exclude<ExtensionToDaemon, { type: "hello" | "tabs" | "result" | "asking" }>;
const REPLY_TYPES: Readonly<Record<PanelRequest["type"], PanelReply["type"]>> = {
  pin: "pinned", bindings: "bindings", share: "shared", unshare: "unshared", activate: "activated", keepalive: "keepalive",
};

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message === "" ? "browser extension request failed" : message.slice(0, 1024);
}
