/**
 * Optional per-origin host access. The extension is installed without site
 * access; the user grants one origin at share time and unsharing revokes it
 * once no shared tab uses that origin.
 */
import { watchedTabs } from "./page.js";

export function hostPatternForUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `${parsed.protocol}//${parsed.hostname}/*`;
  } catch {
    return null;
  }
}

export async function hasHostAccess(url) {
  const pattern = hostPatternForUrl(url);
  if (pattern === null) return false;
  if (chrome.permissions === undefined || typeof chrome.permissions.contains !== "function") return true;
  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

const BROAD_SCOPES = ["<all_urls>", "http://*/*", "https://*/*"];

/** Keep only origins still used by a watched (shared) tab. */
export async function sweepHostPermissions() {
  if (chrome.permissions === undefined || typeof chrome.permissions.getAll !== "function") return;
  const [all, tabs, watched] = await Promise.all([chrome.permissions.getAll(), chrome.tabs.query({}), watchedTabs()]);
  const keep = keptScopes(tabs, watched);
  const removals = (Array.isArray(all.origins) ? all.origins : []).filter((origin) => !keep.has(origin));
  if (removals.length === 0) return;
  await chrome.permissions.remove({ origins: removals }).catch(() => undefined);
}

function keptScopes(tabs, watched) {
  const keep = new Set();
  for (const tab of tabs) {
    if (!Number.isSafeInteger(tab.id) || !watched.has(tab.id)) continue;
    const pattern = hostPatternForUrl(typeof tab.url === "string" ? tab.url : "");
    if (pattern === null) continue;
    keep.add(pattern);
    for (const scope of BROAD_SCOPES) keep.add(scope);
  }
  return keep;
}

export async function sweepHostPermissionsAfterTabClosed(tabId) {
  if (!(await watchedTabs()).has(tabId)) return;
  await sweepHostPermissions().catch(() => undefined);
}
