/** Optional screenshot scope. Chrome's captureVisibleTab requires <all_urls>
 * (or activeTab), so the panel asks for it only from an explicit user click. */
globalThis.ATCUI = globalThis.ATCUI || {};

ATCUI.CAPTURE_SCOPE = "<all_urls>";

ATCUI.refreshCaptureAccess = async function refreshCaptureAccess() {
  if (typeof chrome === "undefined" || chrome.permissions === undefined || typeof chrome.permissions.contains !== "function") {
    ATCUI.state.captureAccess = true;
  } else {
    ATCUI.state.captureAccess = await chrome.permissions.contains({ origins: [ATCUI.CAPTURE_SCOPE] }).catch(() => false);
  }
  ATCUI.renderCaptureNotice();
};

ATCUI.enableCaptureAccess = async function enableCaptureAccess() {
  const granted = await ATCUI.requestHostScope([ATCUI.CAPTURE_SCOPE]);
  ATCUI.state.captureAccess = granted;
  ATCUI.showToast(granted ? "Screenshots are allowed while tabs stay shared." : "Screenshot access was not granted.");
  ATCUI.renderCaptureNotice();
};

ATCUI.renderCaptureNotice = function renderCaptureNotice() {
  const visible = ATCUI.state.connection === "ready" && ATCUI.state.snapshot.bindings.length > 0 && ATCUI.state.captureAccess === false;
  ATCUI.els.captureNotice.hidden = !visible;
};
