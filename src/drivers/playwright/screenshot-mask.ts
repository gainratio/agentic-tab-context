/** Viewport screenshot masking for managed windows; see the extension's capture.js. */
import type { Page } from "playwright-core";

const MASK_SECRETS = `(() => {
  const selector = 'input[type="password"],[autocomplete~="one-time-code"],[autocomplete*="cc-"]';
  for (const element of document.querySelectorAll(selector)) {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const mask = document.createElement("div");
    mask.dataset.atcRedact = "1";
    mask.style.cssText = "position:fixed;left:" + rect.left + "px;top:" + rect.top + "px;width:" + rect.width + "px;height:" + rect.height + "px;background:#111;z-index:2147483647;pointer-events:none";
    document.documentElement.append(mask);
  }
})()`;
const UNMASK_SECRETS = `(() => {
  for (const mask of document.querySelectorAll("[data-atc-redact]")) mask.remove();
})()`;

/** Mask secret-like controls for the duration of `work`, always restoring the page. */
export async function withScreenshotRedaction<T>(page: Page, redact: boolean, work: () => Promise<T>): Promise<T> {
  if (redact) await page.evaluate(MASK_SECRETS);
  try {
    return await work();
  } finally {
    if (redact) await page.evaluate(UNMASK_SECRETS).catch(() => undefined);
  }
}
