/** The extension's own pages: the popup, and the panel of shared tabs. */

/** Only these are heard. A script inside a website's tab, even our own, is not one of them. */
export function isOwnPage(sender) {
  return sender?.url?.startsWith(chrome.runtime.getURL("")) === true;
}

/** Tell the open popup and panel. With neither open there is nobody to tell. */
export function broadcast(message) {
  void Promise.resolve(chrome.runtime.sendMessage?.(message)).catch(() => undefined);
}

/**
 * `chrome.sidePanel.open` needs a user gesture. The popup calls it directly
 * first; this worker path is the fallback and, where the API is unavailable
 * (e.g. Firefox), opens the same panel page in a normal browser tab.
 */
export async function openSidepanel(windowId) {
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
