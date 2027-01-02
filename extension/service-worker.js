/**
 * Agentic Tab Context background worker: links this browser to the local atc
 * daemon over native messaging, reports open tabs, runs commands the daemon
 * sends for tabs the user shared, and brokers the side panel's membership
 * requests. No page content crosses this worker.
 */
import { answer, questionFor } from "./sw/approvals.js";
import { KEEPALIVE_ALARM, dropKeepAliveTab, isTabKeepAlive, pulseKeepAliveTabs, refreshKeepAliveTab, setTabKeepAlive } from "./sw/keepalive.js";
import { runConnectedCommand, setCaptureConnection } from "./sw/lifecycle.js";
import { sweepHostPermissions, sweepHostPermissionsAfterTabClosed } from "./sw/permissions.js";
import { activateContext, connect, isConnected, pinTab, requestBindings, setContextKeepAlive, setMessageHandler, shareTab, unshareContext } from "./sw/native.js";
import { runPageOp } from "./sw/page.js";
import { broadcast, isOwnPage, openSidepanel } from "./sw/pages.js";
import { parseSidepanelMessage } from "./sw/requests.js";
import { share, sharedTabs, stopSharing } from "./sw/shared.js";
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

async function pinActiveTab({ tabId, site }) {
  const reply = await share(tabId, site, pinTab);
  if (reply.ok) broadcastMembershipChanged();
  return reply;
}

async function reinjectWatch(tabId, change) {
  if (change.status !== "loading" || !(await sharedTabs()).has(tabId)) return;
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
  if (request.type === "atc:share") return () => share(request.tabId, request.site, shareTab);
  if (request.type === "atc:unshare") return async () => {
    await stopSharing(request.tabId);
    const reply = await unshareContext(request.context);
    if (reply.ok) await sweepHostPermissions().catch(() => undefined);
    return reply;
  };
  if (request.type === "atc:activate") return () => activateContext(request.context);
  if (request.type === "atc:keepalive") return () => setContextKeepAlive(request.context, request.enabled);
  return null;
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
  stopSharing: (tabId) => stopSharing(tabId),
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
  if (message?.type === "atc:pin") return pinActiveTab(message);
  if (message?.type === "atc:status") {
    if (!isConnected()) void start();
    return chrome.storage.session.get(["atcHost", "atcDaemon"]);
  }
  if (message?.type === "atc:tab-keepalive-status") return { ok: true, keepAlive: await isTabKeepAlive(message.tabId) };
  if (message?.type === "atc:tab-keepalive") return setTabKeepAlive(message.tabId, Boolean(message.enabled));
  return undefined;
}

/** What one of our own pages asked for, or undefined for anything else. */
function handlePageMessage(message, sender) {
  if (!isOwnPage(sender)) return undefined;
  if (message?.type === "atc:question") return Promise.resolve(questionFor(sender));
  if (message?.type === "atc:answer") return Promise.resolve(answer(message, sender));
  if (["atc:pin", "atc:status", "atc:tab-keepalive", "atc:tab-keepalive-status"].includes(message?.type)) return handlePopupMessage(message);
  const request = parseSidepanelMessage(message);
  return request && handleSidepanelRequest(request);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const reply = handlePageMessage(message, sender);
  if (reply === undefined) return false;
  void reply.then(sendResponse, (e) => sendResponse({ ok: false, message: e instanceof Error ? e.message : String(e) }));
  return true;
});
void start();
