/**
 * Strict validation for the side-panel ↔ daemon messages. Pure functions so the
 * service worker and unit tests share one definition of a valid request/reply.
 *
 * Wire contract: docs/ATC-EXTENSION-CONTRACT.md.
 */

const REQUEST_REPLY_TYPES = Object.freeze({
  bindings: "bindings",
  pin: "pinned",
  share: "shared",
  unshare: "unshared",
  activate: "activated",
  keepalive: "keepalive",
});

const REPLY_TYPES = new Set(Object.values(REQUEST_REPLY_TYPES));

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveId(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isContext(value) {
  return typeof value === "string" && value.trim() !== "" && value.length <= 1024;
}

function optionalString(value) {
  return value === undefined || typeof value === "string";
}

function nullableString(value) {
  return value === null || typeof value === "string";
}

export function responseTypeFor(type) {
  return Object.hasOwn(REQUEST_REPLY_TYPES, type) ? REQUEST_REPLY_TYPES[type] : undefined;
}

/**
 * Normalize a message received from a side-panel/popup page. Unknown or
 * malformed messages return undefined and are ignored by the worker.
 */
export function parseSidepanelMessage(message) {
  if (!isRecord(message) || typeof message.type !== "string") return undefined;
  return parseKnownMessage(message);
}

function parseKnownMessage(message) {
  if (message.type === "atc:bindings") return { type: "atc:bindings" };
  if (message.type === "atc:share") return parseShareMessage(message);
  if (message.type === "atc:unshare") return parseUnshareMessage(message);
  if (message.type === "atc:activate") return parseContextMessage("atc:activate", message);
  if (message.type === "atc:keepalive") return parseKeepaliveMessage(message);
  if (message.type === "atc:open-sidepanel") return parseOpenSidepanelMessage(message);
  return undefined;
}

function parseKeepaliveMessage(message) {
  if (!isContext(message.context) || typeof message.enabled !== "boolean") return undefined;
  return { type: "atc:keepalive", context: message.context, enabled: message.enabled };
}

/** `site` is the sensitive site the person was asked about. */
function parseShareMessage({ tabId, site = "" }) {
  return isPositiveId(tabId) && typeof site === "string" ? { type: "atc:share", tabId, site } : undefined;
}

function parseUnshareMessage({ tabId, context }) {
  return isPositiveId(tabId) && isContext(context) ? { type: "atc:unshare", tabId, context } : undefined;
}

function parseContextMessage(type, message) {
  return isContext(message.context) ? { type, context: message.context } : undefined;
}

function parseOpenSidepanelMessage(message) {
  if (message.windowId === undefined) return { type: "atc:open-sidepanel", windowId: undefined };
  return isPositiveId(message.windowId) ? { type: "atc:open-sidepanel", windowId: message.windowId } : undefined;
}

function optionalBoolean(value) {
  return value === undefined || typeof value === "boolean";
}

function bindingFlags(raw) {
  if (!optionalBoolean(raw.keepAlive) || !optionalBoolean(raw.sessionExpired)) return undefined;
  return {
    ...(typeof raw.keepAlive === "boolean" ? { keepAlive: raw.keepAlive } : {}),
    ...(typeof raw.sessionExpired === "boolean" ? { sessionExpired: raw.sessionExpired } : {}),
  };
}

function normalizeBinding(raw) {
  if (!isRecord(raw) || !isContext(raw.context) || typeof raw.browser !== "string" || typeof raw.current !== "boolean") return undefined;
  if (!nullableString(raw.tabId) || !nullableString(raw.source) || !optionalString(raw.url === null ? undefined : raw.url)) return undefined;
  if (!optionalString(raw.title === null ? undefined : raw.title)) return undefined;
  const flags = bindingFlags(raw);
  if (flags === undefined) return undefined;
  return {
    context: raw.context, tabId: raw.tabId, browser: raw.browser, source: raw.source,
    url: typeof raw.url === "string" ? raw.url : null, title: typeof raw.title === "string" ? raw.title : null,
    current: raw.current, ...flags,
  };
}

/**
 * Validate one daemon reply against the request type that is waiting for it.
 * Returns undefined for malformed replies so the caller can settle that request
 * with a clear error (never trust a partial response).
 */
export function normalizeDaemonReply(responseType, message) {
  if (!REPLY_TYPES.has(responseType)) return undefined;
  if (!isRecord(message) || message.type !== responseType) return undefined;
  const base = replyBase(responseType, message);
  if (base === undefined) return undefined;
  if (responseType === "bindings") return normalizeBindingsReply(base, message);
  return normalizeOutcomeReply(base, message);
}

function replyBase(responseType, message) {
  if (!isPositiveId(message.id) || typeof message.ok !== "boolean") return undefined;
  if (!optionalString(message.message) || !optionalString(message.error)) return undefined;
  return {
    type: responseType,
    id: message.id,
    ok: message.ok,
    ...(typeof message.message === "string" ? { message: message.message } : {}),
    ...(typeof message.error === "string" ? { error: message.error } : {}),
  };
}

function normalizeBindingsReply(base, message) {
  if (!Array.isArray(message.bindings)) return undefined;
  if (message.current !== null && typeof message.current !== "string") return undefined;
  const bindings = normalizeBindingList(message.bindings);
  if (bindings === undefined) return undefined;
  return { ...base, current: message.current, bindings };
}

function normalizeBindingList(rawBindings) {
  const bindings = [];
  for (const raw of rawBindings) {
    const binding = normalizeBinding(raw);
    if (binding === undefined) return undefined;
    bindings.push(binding);
  }
  return bindings;
}

function normalizeOutcomeReply(base, message) {
  if (!optionalString(message.context) || !optionalBoolean(message.keepAlive)) return undefined;
  return {
    ...base,
    ...(typeof message.context === "string" ? { context: message.context } : {}),
    ...(typeof message.keepAlive === "boolean" ? { keepAlive: message.keepAlive } : {}),
  };
}
