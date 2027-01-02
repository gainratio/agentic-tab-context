/**
 * Executes one daemon command against one tab and reports the result.
 */
import "../page-agent-words.js";
import { withApproval } from "./approvals.js";
import { send } from "./native.js";
import { captureTab } from "./capture.js";
import { setTabKeepAlive } from "./keepalive.js";
import { runPageOp } from "./page.js";
import { assertShared, stopSharing } from "./shared.js";

/** A handler that needs the person's yes returns `{ question }`; `allowed` is the id of the one they said yes to. */
const HANDLERS = {
  navigate: (tabId, p, allowed) => go(tabId, p, allowed, () => chrome.tabs.update(tabId, { url: String(p.url) })),
  back: (tabId, p, allowed) => go(tabId, p, allowed, () => chrome.tabs.goBack(tabId)),
  forward: (tabId, p, allowed) => go(tabId, p, allowed, () => chrome.tabs.goForward(tabId)),
  reload: (tabId, p, allowed) => go(tabId, p, allowed, () => chrome.tabs.reload(tabId)),
  location: async (tabId) => {
    const tab = await chrome.tabs.get(tabId);
    return { url: tab.url || "", title: tab.title || "" };
  },
  screenshot: (tabId, p) => captureTab(tabId, { redact: p.redact === true }),
  page: (tabId, p, allowed) => runPageOp(tabId, p.op, allowed),
  watch: (tabId) => runPageOp(tabId, { op: "watch" }),
  unwatch: async (tabId) => {
    await stopSharing(tabId);
    await setTabKeepAlive(tabId, false).catch(() => undefined);
    return runPageOp(tabId, { op: "unwatch" });
  },
  keepalive: (tabId, p) => setTabKeepAlive(tabId, p.enabled === true),
};

export async function runCommand(command) {
  try {
    const result = await withApproval(command, (allowed) => perform(command, allowed));
    send({ type: "result", id: command.id, ok: true, result });
  } catch (error) {
    send({ type: "result", id: command.id, ok: false, ...describeError(error) });
  }
}

/** Runs again after the person's yes, so the tab must still be shared then. Ending a share always works. */
async function perform({ action, tabId, payload = {} }, allowed) {
  if (!Object.hasOwn(HANDLERS, action)) throw new Error(`unsupported command ${action}`);
  if (action !== "unwatch") await assertShared(tabId, payload.url);
  return HANDLERS[action](tabId, payload, allowed);
}

function describeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (error.code !== undefined) return { error: error.code, message };
  if (/No tab with id/i.test(message)) return { error: "CONTEXT_CLOSED", message: "the bound tab was closed" };
  if (/Timed out/i.test(message)) return { error: "TIMEOUT", message };
  if (/Cannot access|cannot be scripted|chrome:\/\//i.test(message)) return { error: "UNSUPPORTED_ACTION", message };
  if (/<'all_urls>'|'activeTab' permission|must request permission/i.test(message)) {
    return { error: "PERMISSION_MISSING", message: "Screenshots need the side panel's Allow screenshots permission while tabs are shared." };
  }
  return { error: "ACTION_FAILED", message };
}

async function go(tabId, { url, timeoutMs }, allowed, start) {
  const question = await leaving(tabId, url);
  if (question !== undefined && question.id !== allowed) return { question };
  return navigateAndWait(tabId, timeoutMs, start);
}

/** Some addresses do something the moment they open, and leaving a page loses what was typed there. */
async function leaving(tabId, to) {
  const url = (await chrome.tabs.get(tabId)).url || "about:blank";
  const why = globalThis.__atcWords.kindOfAddress(to) ?? ((await losesWork(tabId, url)) ? "unsaved" : undefined);
  return why && { id: JSON.stringify([why, url, to]), action: "leave", why, url, to };
}

async function losesWork(tabId, url) {
  if (!/^https?:/.test(url)) return false;
  try {
    return (await runPageOp(tabId, { op: "unsaved" })).fields > 0;
  } catch (error) {
    // The browser's own error page has no fields. On any other page that can't be looked at, ask.
    return !/showing error page/i.test(String(error));
  }
}

/** Start a navigation and resolve once the tab finishes loading (or fail after timeoutMs). */
function navigateAndWait(tabId, timeoutMs, start) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`Timed out after ${timeoutMs} ms waiting for the page to load`)), timeoutMs);
    const listener = (id, change) => {
      if (id === tabId && change.status === "complete") finish();
    };
    const finish = (error) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      if (error) reject(error);
      else resolve({ ok: true });
    };
    chrome.tabs.onUpdated.addListener(listener);
    start().catch(finish);
  });
}
