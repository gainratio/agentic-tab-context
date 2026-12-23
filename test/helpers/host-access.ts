import type { BrowserContext } from "playwright-core";

/**
 * Test harness for the browser's optional-permission prompt. chrome://extensions
 * marks the origin as pre-authorized, then a real user-gesture
 * permissions.request() from an extension page completes the grant without a
 * modal that headless Chromium cannot click. Production uses the same request
 * from the user's share click.
 */
export async function grantExtensionHostAccess(context: BrowserContext, extensionId: string, origins: string[]): Promise<void> {
  const extensionsPage = await context.newPage();
  try {
    await extensionsPage.goto("chrome://extensions/");
    await extensionsPage.evaluate(async ({ id, hosts }) => {
      const api = (globalThis as { chrome?: { developerPrivate?: { addHostPermission(id: string, host: string): Promise<void> } } }).chrome?.developerPrivate;
      for (const host of hosts) await api?.addHostPermission(id, host);
    }, { id: extensionId, hosts: origins });
  } finally {
    await extensionsPage.close();
  }
  const extensionPage = await context.newPage();
  try {
    await extensionPage.goto(`chrome-extension://${extensionId}/popup/popup.html`);
    await extensionPage.evaluate((hosts) => {
      const button = document.createElement("button");
      button.id = "test-grant-host";
      button.textContent = "grant";
      button.addEventListener("click", () => {
        const pending = (globalThis as unknown as { chrome: { permissions: { request(args: { origins: string[] }): Promise<boolean> } } }).chrome.permissions.request({ origins: hosts });
        void pending.then((granted) => { (globalThis as { __atcGranted?: boolean }).__atcGranted = granted; });
      });
      document.body.append(button);
    }, origins);
    await extensionPage.click("#test-grant-host");
    await extensionPage.waitForFunction(() => (globalThis as { __atcGranted?: boolean }).__atcGranted !== undefined);
  } finally {
    await extensionPage.close();
  }
}
