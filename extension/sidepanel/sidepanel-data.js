/**
 * Daemon and browser-tab refreshes for the side panel. Every write is guarded
 * by a generation counter so a slow reply can never overwrite a newer one.
 */
globalThis.ATCUI = globalThis.ATCUI || {};

ATCUI.refreshAll = async function refreshAll() {
  await Promise.allSettled([ATCUI.refreshTabs(), ATCUI.refreshBindings()]);
};

ATCUI.refreshTabs = async function refreshTabs() {
  if (!ATCUI.hasChromeTabs || typeof chrome.tabs.query !== "function") return ATCUI.finishTabsLoading();
  const generation = ++ATCUI.tabsGeneration;
  try {
    const tabs = await chrome.tabs.query({});
    const windowId = await ATCUI.currentWindowId(tabs);
    await ATCUI.applyTabs(generation, tabs, windowId);
  } catch {
    if (generation === ATCUI.tabsGeneration) ATCUI.failTabs();
  }
};

ATCUI.finishTabsLoading = function finishTabsLoading() {
  ATCUI.state.tabsLoaded = true;
  ATCUI.renderAll();
};

ATCUI.failTabs = function failTabs() {
  ATCUI.state.tabsLoaded = true;
  ATCUI.showToast("Could not read your browser tabs.");
  ATCUI.renderAll();
};

ATCUI.applyTabs = async function applyTabs(generation, tabs, windowId) {
  await ATCUI.updateNeedsAccess(tabs);
  if (generation !== ATCUI.tabsGeneration) return;
  ATCUI.state.tabs = Array.isArray(tabs) ? tabs : [];
  ATCUI.state.windowId = windowId;
  ATCUI.state.tabsLoaded = true;
  ATCUI.renderAll();
};

ATCUI.currentWindowId = async function currentWindowId(tabs) {
  try {
    const window = await chrome.windows.getCurrent();
    if (window && Number.isSafeInteger(window.id)) return window.id;
  } catch {
    // Fall through to the active tab.
  }
  const active = (Array.isArray(tabs) ? tabs : []).find((tab) => tab.active === true);
  return active && Number.isSafeInteger(active.windowId) ? active.windowId : null;
};

ATCUI.updateNeedsAccess = async function updateNeedsAccess(tabs) {
  const next = {};
  if (chrome.permissions === undefined || typeof chrome.permissions.contains !== "function") {
    ATCUI.state.needsAccess = next;
    return;
  }
  const checks = await Promise.all((Array.isArray(tabs) ? tabs : []).map((tab) => ATCUI.tabAccess(tab)));
  for (const entry of checks) if (entry !== null) next[entry[0]] = entry[1];
  ATCUI.state.needsAccess = next;
};

ATCUI.tabAccess = async function tabAccess(tab) {
  if (!Number.isSafeInteger(tab.id) || !ATCState.isSupportedUrl(tab.url)) return null;
  const pattern = ATCUI.permissionPattern(tab.url);
  if (pattern === null) return null;
  const granted = await ATCUI.hasAccess(pattern);
  return granted === false ? [tab.id, true] : null;
};

/** Chrome match patterns have no port: one grant covers every port on a hostname. */
ATCUI.permissionPattern = function permissionPattern(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `${parsed.protocol}//${parsed.hostname}/*`;
  } catch {
    return null;
  }
};

ATCUI.hasAccess = async function hasAccess(pattern) {
  const cached = ATCUI.permissionCache.get(pattern);
  if (cached !== undefined) return cached;
  try {
    const granted = await chrome.permissions.contains({ origins: [pattern] });
    if (granted) ATCUI.permissionCache.set(pattern, true);
    return granted;
  } catch {
    return null;
  }
};

/**
 * Ask the browser for host access to the selected tabs. Called directly from
 * the share click so it runs inside the user gesture; harnesses without the
 * permissions API keep the daemon's share gate as the authority.
 */
ATCUI.requestHostScope = async function requestHostScope(patterns) {
  try {
    return (await chrome.permissions.request({ origins: patterns })) === true;
  } catch {
    return false;
  }
};

ATCUI.ensureHostAccess = async function ensureHostAccess(rows) {
  if (typeof chrome === "undefined" || chrome.permissions === undefined || typeof chrome.permissions.request !== "function") {
    return true;
  }
  const selected = (Array.isArray(rows) ? rows : []).filter((row) => ATCUI.permissionPattern(row && row.url) !== null);
  if (selected.length === 0) return true;
  // Sharing asks only for the selected origins. Screenshots use a separate,
  // explicit opt-in because captureVisibleTab cannot be satisfied per-origin.
  const patterns = [...new Set(selected.map((row) => ATCUI.permissionPattern(row.url)).filter((pattern) => pattern !== null))];
  const granted = await ATCUI.requestHostScope(patterns);
  if (granted) for (const pattern of patterns) ATCUI.permissionCache.set(pattern, true);
  return granted;
};

ATCUI.authorizeShare = async function authorizeShare(rows) {
  if (await ATCUI.ensureHostAccess(rows)) return true;
  ATCUI.showToast("Site access was not granted, so the tab was not shared.");
  return false;
};

ATCUI.refreshBindings = async function refreshBindings() {
  if (!ATCUI.hasRuntime) return ATCUI.bindingsUnavailable("Open this panel from the Agentic Tab Context extension.");
  const generation = ++ATCUI.bindingsGeneration;
  let reply;
  try {
    reply = await chrome.runtime.sendMessage({ type: "atc:bindings" });
  } catch {
    reply = { ok: false, message: "Could not reach atc. Reopen this panel or run `atc doctor`." };
  }
  if (generation !== ATCUI.bindingsGeneration) return;
  ATCUI.applyBindings(ATCState.normalizeBindingsReply(reply));
};

ATCUI.bindingsUnavailable = function bindingsUnavailable(message) {
  ATCUI.state.snapshot = { current: null, bindings: [] };
  ATCUI.state.connection = "error";
  ATCUI.state.connectionMessage = message;
  ATCUI.renderAll();
};

ATCUI.applyBindings = function applyBindings(normalized) {
  if (normalized.ok) {
    ATCUI.state.snapshot = { current: normalized.current, bindings: normalized.bindings };
    ATCUI.state.connection = "ready";
    ATCUI.state.connectionMessage = "";
  } else {
    ATCUI.state.snapshot = { current: null, bindings: [] };
    ATCUI.state.connection = "error";
    ATCUI.state.connectionMessage = normalized.message || "atc is starting. Wait a moment or run `atc doctor`.";
  }
  ATCUI.renderAll();
  void ATCUI.refreshCaptureAccess();
};

ATCUI.onRuntimeMessage = function onRuntimeMessage(message) {
  if (typeof message !== "object" || message === null) return false;
  if (message.type === "atc:tabs-changed") {
    void ATCUI.refreshTabs();
    void ATCUI.refreshBindings();
  } else if (message.type === "atc:bindings-changed") {
    void ATCUI.refreshBindings();
  }
  return false;
};

ATCUI.poll = function poll() {
  if (document.visibilityState !== "visible" || ATCUI.polling) return;
  ATCUI.polling = true;
  void ATCUI.refreshAll().finally(() => {
    ATCUI.polling = false;
  });
};

ATCUI.startPolling = function startPolling() {
  if (ATCUI.pollTimer !== null) return;
  ATCUI.pollTimer = setInterval(ATCUI.poll, 6000);
};
