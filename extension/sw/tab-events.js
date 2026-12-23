/** Reconciliation for tabs that move, close, attach, detach, or are replaced (S-20). */
export function forgetTab(tabId, deps) {
  return Promise.allSettled([
    deps.setWatched(tabId, false),
    deps.dropKeepAlive(tabId),
    deps.sweepHostPermissions(tabId),
  ]);
}

/** Chrome sends (addedTabId, removedTabId) when a preloaded tab replaces another document. */
export async function replacedTab(addedTabId, removedTabId, deps) {
  await forgetTab(removedTabId, deps);
  deps.scheduleChanged();
  return { addedTabId, removedTabId };
}
