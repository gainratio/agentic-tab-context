/** Viewport screenshot masking for managed windows; see the extension's capture.js. */
import type { Page } from "playwright-core";

const MASK_SECRETS = `(() => {
  const selector = 'input[type="password"],[autocomplete~="one-time-code"],[autocomplete*="cc-"],canvas,video';
  function region(doc, offsetX, offsetY) {
    if (!doc.documentElement) return;
    for (const element of doc.querySelectorAll(selector)) addMask(element, offsetX, offsetY);
    for (const frame of doc.querySelectorAll("iframe")) maskFrame(frame, offsetX, offsetY);
  }
  function maskFrame(frame, offsetX, offsetY) {
    const rect = frame.getBoundingClientRect();
    let child = null;
    try { child = frame.contentDocument; } catch { child = null; }
    if (child && child.documentElement) region(child, offsetX + rect.left, offsetY + rect.top);
    else addRect(offsetX + rect.left, offsetY + rect.top, rect.width, rect.height);
  }
  function addMask(element, offsetX, offsetY) {
    const rect = element.getBoundingClientRect();
    addRect(offsetX + rect.left, offsetY + rect.top, rect.width, rect.height);
  }
  function addRect(left, top, width, height) {
    if (width === 0 || height === 0) return;
    const mask = document.createElement("div");
    mask.dataset.atcRedact = "1";
    mask.style.cssText = "position:fixed;left:" + left + "px;top:" + top + "px;width:" + width + "px;height:" + height + "px;background:#111;z-index:2147483647;pointer-events:none";
    document.documentElement.append(mask);
  }
  region(document, 0, 0);
})()`;
const UNMASK_SECRETS = `(() => {
  for (const mask of document.querySelectorAll("[data-atc-redact]")) mask.remove();
})()`;

/** Mask secret controls and unreadable regions for the duration of `work`, always restoring the page. */
export async function withScreenshotRedaction<T>(page: Page, redact: boolean, work: () => Promise<T>): Promise<T> {
  if (redact) await page.evaluate(MASK_SECRETS);
  try {
    return await work();
  } finally {
    if (redact) await page.evaluate(UNMASK_SECRETS).catch(() => undefined);
  }
}
