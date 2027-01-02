/**
 * The tabs the person shared. This list alone decides what may be read or used. atc only sends
 * commands, and any program could send them in its place, so nothing that arrives from there puts a
 * tab on the list. Only a click in the popup or the side panel does.
 */
import "../sidepanel/state.js";
import { Refusal } from "./refusal.js";

let tail = Promise.resolve();

/** Each shared tab, with the sensitive site the person said yes to ("" for an ordinary one). */
export async function sharedTabs() {
  const { atcShared = [] } = await chrome.storage.session.get("atcShared");
  return new Map(atcShared);
}

/** One change at a time, so two tabs shared at once both stay. Resolves with the list as it was. */
function change(edit) {
  const result = tail.then(async () => {
    const [before, after] = [await sharedTabs(), await sharedTabs()];
    edit(after);
    await chrome.storage.session.set({ atcShared: [...after] });
    return before;
  });
  tail = result.catch(() => undefined);
  return result;
}

export const stopSharing = (tabId) => change((tabs) => tabs.delete(tabId));
export const stopSharingAll = () => change((tabs) => tabs.clear());

/** The person shares a tab. `confirmed` is the sensitive site they were asked about, if any. */
export async function share(tabId, confirmed, tellAtc) {
  const { site } = ATCState.classifyUrl((await chrome.tabs.get(tabId)).url);
  if (site !== (confirmed ?? "")) return { ok: false, message: "The tab is on another site now. Look at it and share it again." };
  const before = await change((tabs) => tabs.set(tabId, site)); // First, because atc starts reading at once.
  const reply = await tellAtc(tabId);
  if (!reply.ok && !before.has(tabId)) await stopSharing(tabId);
  return reply;
}

/** Throws unless the person shared this tab, and where it is and goes is not a sensitive site they didn't say yes to. */
export async function assertShared(tabId, destination) {
  const tabs = await sharedTabs();
  if (!tabs.has(tabId)) {
    throw new Refusal("TAB_NOT_SHARED", 'this tab isn\'t shared; ask the person to click the Tab Context icon on it and choose "Let my assistant use this tab"');
  }
  for (const address of [(await chrome.tabs.get(tabId)).url, destination]) {
    const { site, supported, category } = ATCState.classifyUrl(address);
    if (site !== "" && site !== tabs.get(tabId)) throw new Refusal("ACTION_BLOCKED_SENSITIVE", lockedText(ATCState.hostOf(address), supported, category));
  }
}

function lockedText(host, supported, category) {
  if (!supported) return `atc can't open or use this kind of page (${category})`;
  return `${host} is a sensitive site (${category}) and stays locked; ask the person to open it in this tab themselves and share the tab again`;
}
