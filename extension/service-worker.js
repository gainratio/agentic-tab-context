/**
 * Agentic Tab Context background worker: links this browser to the local atc
 * daemon over native messaging, reports open tabs, runs commands the daemon
 * sends for tabs the user shared, and brokers the side panel's membership
 * requests. No page content crosses this worker.
 */
import { KEEPALIVE_ALARM, dropKeepAliveTab, isTabKeepAlive, pulseKeepAliveTabs, refreshKeepAliveTab, setTabKeepAlive } from "./sw/keepalive.js";
import { runConnectedCommand, setCaptureConnection } from "./sw/lifecycle.js";
import { sweepHostPermissions, sweepHostPermissionsAfterTabClosed } from "./sw/permissions.js";
import { activateContext, connect, isConnected, pinTab, requestBindings, setContextKeepAlive, setMessageHandler, shareTab, unshareContext } from "./sw/native.js";
import { runPageOp, setWatched, watchedTabs } from "./sw/page.js";
import { parseSidepanelMessage } from "./sw/requests.js";
import { forgetTab, replacedTab } from "./sw/tab-events.js";
import { pushTabs } from "./sw/tabs.js";

/** Chrome's minimum alarm period; only used to retry if the native host is not installed yet. */
const RETRY_ALARM = { name: "atc-reconnect", periodInMinutes: 0.5 };

setMessageHandler(async (message) => {
  if (message.type === "command") await runConnectedCommand(message);
  else if (message.type === "daemon") await onDaemon(message.connected);
  // bindings/pinned/shared/unshared/activated/keepalive replies are settled inside sw/native.js.
});

async function onDaemon(connected) {
  const cleanup = setCaptureConnection(connected);
  await chrome.storage.session.set({ atcDaemon: connected });
  await cleanup;
  if (connected) await pushTabs();
  broadcastMembershipChanged();
}

async function start() {
  await chrome.alarms.create(RETRY_ALARM.name, { periodInMinutes: RETRY_ALARM.periodInMinutes });
  await connect();
  await pushTabs();
}

async function pinActiveTab(tabId) {
  const reply = await pinTab(tabId);
  if (reply.ok) broadcastMembershipChanged();
  return reply;
}

async function reinjectWatch(tabId, change) {
  if (change.status !== "loading" || !(await watchedTabs()).has(tabId)) return;
  await runPageOp(tabId, { op: "watch" }).catch(() => undefined);
}

/** Coalesce a burst of tab events into one daemon push and one panel invalidation. */
let tabsChangedQueued = false;
let tabsChangedTail = Promise.resolve();
function scheduleTabsChanged() {
  if (tabsChangedQueued) return;
  tabsChangedQueued = true;
  tabsChangedTail = tabsChangedTail
    .then(async () => {
      tabsChangedQueued = false;
      await pushTabs();
      broadcastMembershipChanged();
    })
    .catch(() => {
      tabsChangedQueued = false;
    });
}

/** Invalidate both views after any membership or tab-list change. */
function broadcastMembershipChanged() {
  broadcast({ type: "atc:tabs-changed" });
  broadcast({ type: "atc:bindings-changed" });
}

function broadcast(message) {
  try {
    const result = chrome.runtime.sendMessage?.(message);
    if (result !== undefined && result !== null && typeof result.catch === "function") {
      result.catch(() => undefined);
    }
  } catch {
    // No panel is open, or it was closed between events.
  }
}

async function handleSidepanelRequest(request) {
  if (request.type === "atc:bindings") return requestBindings();
  if (request.type === "atc:open-sidepanel") return openSidepanel(request.windowId);
  const action = sidepanelAction(request);
  if (action === null) return { ok: false, message: "Unsupported request." };
  const reply = await action();
  if (reply.ok) broadcastMembershipChanged();
  return reply;
}

function sidepanelAction(request) {
  if (request.type === "atc:share") return () => shareTab(request.tabId);
  if (request.type === "atc:unshare") return async () => {
    const reply = await unshareContext(request.context);
    if (reply.ok) await sweepHostPermissions().catch(() => undefined);
    return reply;
  };
  if (request.type === "atc:activate") return () => activateContext(request.context);
  if (request.type === "atc:keepalive") return () => setContextKeepAlive(request.context, request.enabled);
  return null;
}

/**
 * `chrome.sidePanel.open` needs a user gesture. The popup calls it directly
 * first; this worker path is the fallback and, where the API is unavailable
 * (e.g. Firefox), opens the same panel page in a normal browser tab.
 */
async function openSidepanel(windowId) {
  const target = await targetWindowId(windowId);
  if (target === null) return { ok: false, message: "No browser window is available." };
  if (await openSidePanelApi(target)) return { ok: true, mode: "sidepanel" };
  return openPanelTab(target);
}

async function targetWindowId(windowId) {
  if (Number.isSafeInteger(windowId) && windowId > 0) return windowId;
  try {
    return (await chrome.windows.getLastFocused()).id ?? null;
  } catch {
    return null;
  }
}

async function openSidePanelApi(windowId) {
  if (chrome.sidePanel === undefined || typeof chrome.sidePanel.open !== "function") return false;
  try {
    await chrome.sidePanel.open({ windowId });
    return true;
  } catch {
    return false;
  }
}

async function openPanelTab(windowId) {
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL("sidepanel/index.html"), windowId, active: true });
    return { ok: true, mode: "tab" };
  } catch {
    return { ok: false, message: "Could not open the shared tabs panel." };
  }
}

function listen(event, listener) {
  if (event !== undefined && typeof event.addListener === "function") event.addListener(listener);
}

chrome.runtime.onInstalled.addListener(() => void start());
chrome.runtime.onStartup.addListener(() => void start());
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RETRY_ALARM.name && !isConnected()) void start();
  if (alarm.name === KEEPALIVE_ALARM.name) void pulseKeepAliveTabs();
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  void reinjectWatch(tabId, change);
  if (change.status === "complete") void refreshKeepAliveTab(tabId);
  if (change.status === "complete" || change.title || change.url) scheduleTabsChanged();
});
listen(chrome.tabs.onCreated, () => scheduleTabsChanged());
const tabEventDeps = {
  setWatched: (tabId, watched) => setWatched(tabId, watched),
  dropKeepAlive: (tabId) => dropKeepAliveTab(tabId),
  sweepHostPermissions: (tabId) => sweepHostPermissionsAfterTabClosed(tabId),
  scheduleChanged: () => scheduleTabsChanged(),
};
listen(chrome.tabs.onRemoved, (tabId) => {
  void forgetTab(tabId, tabEventDeps);
  scheduleTabsChanged();
});
for (const event of [chrome.tabs.onMoved, chrome.tabs.onAttached, chrome.tabs.onDetached, chrome.tabs.onActivated, chrome.windows.onFocusChanged]) {
  listen(event, () => scheduleTabsChanged());
}
listen(chrome.tabs.onReplaced, (addedTabId, removedTabId) => void replacedTab(addedTabId, removedTabId, tabEventDeps));

async function handlePopupMessage(message) {
  if (message?.type === "atc:pin") return pinActiveTab(message.tabId);
  if (message?.type === "atc:status") {
    if (!isConnected()) void start();
    return chrome.storage.session.get(["atcHost", "atcDaemon"]);
  }
  if (message?.type === "atc:tab-keepalive-status") return { ok: true, keepAlive: await isTabKeepAlive(message.tabId) };
  if (message?.type === "atc:tab-keepalive") return setTabKeepAlive(message.tabId, Boolean(message.enabled));
  return undefined;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const popup = ["atc:pin", "atc:status", "atc:tab-keepalive", "atc:tab-keepalive-status"].includes(message?.type);
  if (popup) {
    void handlePopupMessage(message).then(sendResponse, (e) => sendResponse({ ok: false, message: String(e) }));
    return true;
  }
  const request = parseSidepanelMessage(message);
  if (request === undefined) return false;
  void handleSidepanelRequest(request).then(sendResponse, (e) => sendResponse({ ok: false, message: e instanceof Error ? e.message : String(e) }));
  return true;
});
void start();
