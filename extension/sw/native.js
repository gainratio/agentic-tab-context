/**
 * The persistent link to the local atc daemon: a native-messaging port to the
 * host that `atc setup` registered. While the port is open the browser keeps
 * this service worker alive. There is no network listener anywhere.
 *
 * Side-panel membership requests share the same port. Each one carries a
 * positive request id and waits for exactly one typed reply; a disconnect or
 * timeout settles every pending request instead of leaving the panel spinning.
 */
import { browserName, instanceId } from "./identity.js";
import { hasHostAccess } from "./permissions.js";
import { normalizeDaemonReply, responseTypeFor } from "./requests.js";

const HOST_NAME = "com.gainratio.atc";
/** What this extension speaks, as EXTENSION_PROTOCOL_VERSION in src/contracts/extension.ts. 3: risky actions ask the person. */
const PROTOCOL = 3;
const NATIVE_REPLY_TYPES = new Set(["bindings", "pinned", "shared", "unshared", "activated", "keepalive"]);
const REQUEST_TIMEOUT_MS = Object.freeze({
  bindings: 10_000,
  pin: 35_000,
  share: 35_000,
  unshare: 15_000,
  activate: 15_000,
  keepalive: 15_000,
});

let port = null;
let onMessage = () => undefined;
let nextRequestId = 1;
const pending = new Map();
/** What has arrived of a message that is too big for one (src/transport/parts.ts). */
let joined = "";

export function setMessageHandler(handler) {
  onMessage = handler;
}

export function isConnected() {
  return port !== null;
}

export async function connect() {
  if (port !== null) return;
  port = chrome.runtime.connectNative(HOST_NAME);
  port.onMessage.addListener((part) => {
    const message = whole(part);
    if (message !== undefined && !receiveReply(message)) void onMessage(message);
  });
  port.onDisconnect.addListener(() => {
    const error = chrome.runtime.lastError ? chrome.runtime.lastError.message : "";
    port = null;
    settleAll(`atc disconnected${error ? ` (${error})` : ""}. Reopen the panel to try again.`);
    void chrome.storage.session.set({ atcHost: error ? `missing: ${error}` : "disconnected", atcDaemon: false });
    void onMessage({ type: "daemon", connected: false });
  });
  await chrome.storage.session.set({ atcHost: "connected" });
  send({ type: "hello", browser: browserName(), instance: await instanceId(), protocol: PROTOCOL, version: typeof chrome.runtime.getManifest === "function" ? chrome.runtime.getManifest().version : "unknown" });
}

/** The message, or undefined while more parts of it are to come. */
function whole(message) {
  if (message?.type !== "part") {
    joined = ""; // Parts come one right after the other, so the rest of these got lost.
    return message;
  }
  joined += message.text;
  if (!message.last) return undefined;
  const text = joined;
  joined = "";
  return JSON.parse(text);
}

export function send(message) {
  if (port === null) return false;
  port.postMessage(message);
  return true;
}

/** Read-only workspace snapshot for the side panel. */
export function requestBindings() {
  return requestDaemon("bindings");
}

/** User-initiated popup bind: shares the tab and makes it the active context. */
export async function pinTab(tabId) {
  if (!Number.isSafeInteger(tabId) || tabId <= 0) return Promise.resolve({ ok: false, message: "Invalid tab id." });
  if (!(await tabHostAccess(tabId))) return { ok: false, message: "Grant site access for this tab from the popup before sharing it." };
  return requestDaemon("pin", { tabId });
}

/** User-initiated share of a raw browser tab id (sensitive URLs are allowed only through this path). */
export async function shareTab(tabId) {
  if (!Number.isSafeInteger(tabId) || tabId <= 0) return Promise.resolve({ ok: false, message: "Invalid tab id." });
  if (!(await tabHostAccess(tabId))) return { ok: false, message: "Grant site access for this tab from the panel before sharing it." };
  return requestDaemon("share", { tabId });
}

/** A tab with a known HTTP(S) URL must already have per-origin access; unknown tabs fall through to the daemon. */
async function tabHostAccess(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const url = typeof tab?.url === "string" ? tab.url : "";
    if (url === "") return true;
    return await hasHostAccess(url);
  } catch {
    return true;
  }
}

export function unshareContext(context) {
  if (typeof context !== "string" || context.trim() === "") {
    return Promise.resolve({ ok: false, message: "Invalid context." });
  }
  return requestDaemon("unshare", { context });
}

export function activateContext(context) {
  if (typeof context !== "string" || context.trim() === "") {
    return Promise.resolve({ ok: false, message: "Invalid context." });
  }
  return requestDaemon("activate", { context });
}

export function setContextKeepAlive(context, enabled) {
  if (typeof context !== "string" || context.trim() === "" || typeof enabled !== "boolean") {
    return Promise.resolve({ ok: false, message: "Invalid keep-alive request." });
  }
  return requestDaemon("keepalive", { context, enabled });
}

async function requestDaemon(type, payload = {}) {
  const responseType = responseTypeFor(type);
  if (responseType === undefined) return { ok: false, message: `Unsupported request: ${type}` };
  if (port === null && typeof chrome.runtime?.connectNative === "function") await connect().catch(() => undefined);
  if (port === null) return { ok: false, message: "atc is starting or not installed. Run `atc setup` if this persists." };
  return createPendingRequest(type, responseType, payload);
}

function createPendingRequest(type, responseType, payload) {
  const id = allocateRequestId();
  return new Promise((resolve) => {
    const timer = setTimeout(() => settleTimeout(id, resolve), REQUEST_TIMEOUT_MS[type] ?? 15_000);
    pending.set(id, { responseType, resolve, timer });
    if (send({ type, id, ...payload })) return;
    clearTimeout(timer);
    pending.delete(id);
    resolve({ ok: false, message: "atc is not connected." });
  });
}

function settleTimeout(id, resolve) {
  if (!pending.has(id)) return;
  pending.delete(id);
  resolve({ ok: false, message: "atc did not respond in time. Check that the daemon is running." });
}

/** Resolve the pending request this message answers. Returns false for command/other traffic. */
function receiveReply(message) {
  if (typeof message !== "object" || message === null || !NATIVE_REPLY_TYPES.has(message.type)) return false;
  const entry = pending.get(message.id);
  if (entry === undefined) return true;
  if (entry.responseType !== message.type) return true;
  clearTimeout(entry.timer);
  pending.delete(message.id);
  const reply = normalizeDaemonReply(entry.responseType, message);
  entry.resolve(reply ?? { ok: false, message: "atc sent an invalid response. Update atc and retry." });
  return true;
}

function allocateRequestId() {
  while (pending.has(nextRequestId)) nextRequestId = nextRequestId >= 2_147_483_647 ? 1 : nextRequestId + 1;
  const id = nextRequestId;
  nextRequestId = nextRequestId >= 2_147_483_647 ? 1 : nextRequestId + 1;
  return id;
}

function settleAll(message) {
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    entry.resolve({ ok: false, message });
  }
  pending.clear();
}
