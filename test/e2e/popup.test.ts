import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";
import { ROOT } from "../helpers/cli.js";

let browser: Browser;
const pages: Page[] = [];
beforeAll(async () => {
  const executablePath = resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
});
afterEach(async () => Promise.all(pages.splice(0).map((page) => page.close())));
afterAll(async () => browser?.close());

/** What the popup asked the worker for, oldest first, and the tab that is in front now. */
declare const fixture: { sent: Array<{ type: string; tabId?: number; enabled?: boolean }>; inFront: { id: number; title: string; url: string } };

async function popup(rejectPin = false): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 320, height: 340 } });
  pages.push(page);
  await page.addInitScript(({ rejectPin }) => {
    Object.defineProperty(globalThis, "fixture", { value: { sent: [], inFront: { id: 7, title: "Fixture tab", url: "https://example.test/" } } });
    Object.defineProperty(globalThis, "chrome", { value: {
      tabs: { query: async () => [fixture.inFront] },
      runtime: { sendMessage: async (message: { type: string; enabled?: boolean }) => {
        fixture.sent.push(message);
        if (message.type === "atc:status") return { atcDaemon: true };
        if (message.type === "atc:tab-keepalive-status") return { ok: true, keepAlive: false };
        if (message.type === "atc:tab-keepalive") return { ok: true, keepAlive: Boolean(message.enabled) };
        if (rejectPin) throw new Error("Disconnected");
        return { ok: true, context: "ctx_fixture" };
      } },
    } });
  }, { rejectPin });
  await page.goto(pathToFileURL(join(ROOT, "extension/popup/popup.html")).href);
  await page.waitForFunction(() => !(document.getElementById("bind-btn") as HTMLButtonElement).disabled);
  return page;
}

it("explains toolbar usage when opened as a file without extension APIs", async () => {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  pages.push(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(pathToFileURL(join(ROOT, "extension/popup/popup.html")).href);
  expect(await page.getByRole("heading", { name: "Open this from your browser toolbar" }).isVisible()).toBe(true);
  expect(await page.locator("#status-text").innerText()).toBe("Opened outside the browser extension");
  expect(await page.locator("#standalone-help").innerText()).toContain("chrome://extensions");
  expect(await page.locator("#standalone-help").innerText()).toContain("return to your assistant");
  expect(await page.locator("#bind-btn").isVisible()).toBe(false);
  expect(await page.locator(".tab-box").isVisible()).toBe(false);
  expect(errors).toEqual([]);
  const card = await page.locator(".card").boundingBox();
  expect(card!.width).toBeGreaterThan(400);
  expect(Math.abs(card!.x + card!.width / 2 - 550)).toBeLessThan(2);
});

it("shows that nothing can be shared while atc is shut down", async () => {
  const page = await popup();
  const button = page.locator("#bind-btn");
  const opacity = async (): Promise<number> => Number(await button.evaluate((el) => getComputedStyle(el).opacity));
  expect(await opacity()).toBe(1);

  await page.evaluate("applyStatus({ atcDaemon: false, atcHost: 'connected' })");
  expect(await page.locator("#status-text").innerText()).toContain("any atc command starts it again");
  expect(await button.isDisabled()).toBe(true);
  expect(await opacity()).toBeLessThan(1);
});

it("announces status and binding feedback, and works from the keyboard", async () => {
  const page = await popup();
  expect(await page.locator("#status-text").getAttribute("role")).toBe("status");
  expect(await page.locator("#feedback").getAttribute("aria-live")).toBe("polite");
  await page.keyboard.press("Tab");
  expect(await page.locator("#bind-btn").evaluate((el) => el === document.activeElement)).toBe(true);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !document.getElementById("feedback")!.hidden);
  expect(await page.locator("#feedback").innerText()).toContain("Bound.");
});

it("shares the tab it shows, also when another one came to the front meanwhile", async () => {
  const page = await popup();
  expect(await page.locator("#tab-title").innerText()).toBe("Fixture tab");
  await page.evaluate(() => { fixture.inFront = { id: 8, title: "Another tab", url: "https://other.test/" }; });
  await page.getByRole("button", { name: "Let my assistant use this tab" }).click();
  await page.locator("#feedback").getByText("Bound.").waitFor();
  expect(await page.evaluate(() => fixture.sent.filter(({ type }) => type === "atc:pin"))).toMatchObject([{ tabId: 7 }]);
});

function luminance(color: string): number {
  const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
}

it("keeps readable hover text and a visible keyboard focus indicator", async () => {
  const page = await popup();
  const button = page.locator("#bind-btn");
  await button.hover();
  const colors = await button.evaluate((el) => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor }));
  const values = [luminance(colors.color), luminance(colors.background)].sort((a, b) => a - b);
  expect((values[1]! + 0.05) / (values[0]! + 0.05)).toBeGreaterThanOrEqual(4.5);
  await page.keyboard.press("Tab");
  const outline = await button.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
});

it("reports a lost connection and restores the bind control", async () => {
  const page = await popup(true);
  await page.getByRole("button", { name: "Let my assistant use this tab" }).click();
  await page.waitForFunction(() => !document.getElementById("feedback")!.hidden, undefined, { timeout: 2_000 });
  expect(await page.locator("#feedback").innerText()).toContain("Could not bind");
  expect(await page.locator("#bind-btn").isEnabled()).toBe(true);
});

it("opens the shared-tabs side panel for the current window", async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 420 } });
  pages.push(page);
  await page.addInitScript(() => {
    const calls: unknown[] = [];
    Object.defineProperty(globalThis, "__atcCalls", { value: calls, configurable: true });
    Object.defineProperty(globalThis, "__atcClosed", { value: false, configurable: true, writable: true });
    Object.defineProperty(globalThis, "close", { value: () => { (globalThis as unknown as { __atcClosed: boolean }).__atcClosed = true; }, configurable: true });
    Object.defineProperty(globalThis, "chrome", { value: {
      tabs: { query: async () => [{ id: 7, title: "Fixture tab", url: "https://example.test/", windowId: 12 }] },
      sidePanel: { open: async (options: unknown) => { calls.push(options); } },
      runtime: { sendMessage: async (message: { type: string }) => message.type === "atc:status" ? { atcDaemon: true } : { ok: true } },
    } });
  });
  await page.goto(pathToFileURL(join(ROOT, "extension/popup/popup.html")).href);
  await page.waitForFunction(() => !(document.getElementById("bind-btn") as HTMLButtonElement).disabled);
  await page.getByRole("button", { name: "Open shared tabs" }).click();
  await page.waitForFunction(() => (globalThis as unknown as { __atcCalls: unknown[] }).__atcCalls.length === 1);
  expect(await page.evaluate(() => (globalThis as unknown as { __atcCalls: unknown[] }).__atcCalls[0])).toEqual({ windowId: 12 });
  expect(await page.evaluate(() => (globalThis as unknown as { __atcClosed: boolean }).__atcClosed)).toBe(true);
});

it("toggles per-tab keep-alive directly from the popup switch", async () => {
  const page = await popup();
  const toggle = page.getByRole("switch", { name: /Keep this tab signed in.*Asks the website for this page again once a minute/i });
  expect(await toggle.isChecked()).toBe(false);
  await toggle.click();
  await page.waitForFunction(() => !document.getElementById("feedback")!.hidden);
  expect(await toggle.isChecked()).toBe(true);
  expect(await page.locator("#feedback").innerText()).toContain("Keep-alive on");
});
