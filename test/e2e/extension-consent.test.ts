/**
 * Real extension, real daemon, no test escape hatch: an agent cannot bind a tab
 * the user has not shared. Only the real side panel can add it, and it asks
 * for per-origin host access at that consent point.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, type Page, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NATIVE_HOST_NAME } from "../../src/contracts/extension.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";
import { EXTENSION_DIR, extensionIdFromKey, extensionManifest, hostManifest, writeLauncher } from "../../src/native/install.js";
import { type CliResult, type Json, cli, eventually } from "../helpers/cli.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { grantExtensionHostAccess } from "../helpers/host-access.js";

declare const chrome: {
  permissions: {
    getAll(): Promise<{ origins: string[]; permissions: string[] }>;
    contains(query: { origins: string[] }): Promise<boolean>;
  };
};


let home: string;
let userDataDir: string;
let fixtures: FixtureServer;
let context: BrowserContext;
let page: Page;
let atc: (...args: string[]) => Promise<CliResult>;

function registerHost(): void {
  const paths = resolvePaths({ ATC_HOME: home });
  writeLauncher(paths);
  const { key, geckoId } = extensionManifest();
  const dir = join(userDataDir, "NativeMessagingHosts");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${NATIVE_HOST_NAME}.json`), JSON.stringify(hostManifest(paths.nativeHost, false, [extensionIdFromKey(key)], geckoId)));
}

async function launchWithExtension(): Promise<BrowserContext> {
  const executablePath = resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
  return chromium.launchPersistentContext(userDataDir, {
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
  });
}

const fixtureTabs = (): Promise<CliResult> => atc("tabs", "--query", "Fixture App", "--browser", "chromium");
const tabsOf = (result: CliResult): Json[] => (result.json.tabs as Json[] | undefined) ?? [];

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "atc-consent-"));
  userDataDir = mkdtempSync(join(tmpdir(), "atc-consent-profile-"));
  atc = cli({ ATC_HOME: home, ATC_ALLOW_AGENT_BIND: "0" });
  fixtures = await startFixtureServer();
  registerHost();
  await atc("tabs");
  context = await launchWithExtension();
  page = await context.newPage();
  await page.goto(`${fixtures.baseUrl}/app.html`);
});

afterAll(async () => {
  await atc("shutdown");
  await context?.close();
  await fixtures?.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("real-extension share consent", () => {
  it("refuses an agent bind until the real side panel shares the tab", async () => {
    const listed = await eventually(fixtureTabs, (result) => tabsOf(result).length === 1);
    const tab = tabsOf(listed)[0];
    const extensionId = extensionIdFromKey(extensionManifest().key);
    const pattern = `${new URL(fixtures.baseUrl).protocol}//${new URL(fixtures.baseUrl).hostname}/*`;
    const hostScope = ["<all_urls>"];

    const refused = await atc("bind", "--tab", String(tab?.tabId));
    expect(refused.json).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });

    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel/index.html`);
    await panel.locator("#tab-list [data-tab-id]").first().waitFor({ state: "visible", timeout: 20_000 });
    const row = panel.locator("#tab-list [data-tab-id]").filter({ hasText: "Fixture App" }).first();
    await row.locator("[data-select-id]").check();
    await panel.locator("#share-selected").click();
    await grantExtensionHostAccess(context, extensionId, hostScope);
    await panel.bringToFront();
    await panel.locator("#inline-share").click();

    const shared = await eventually(
      () => atc("bindings"),
      (result) => Array.isArray(result.json.bindings) && (result.json.bindings as Json[]).some((binding) => String(binding.title) === "Fixture App"),
    );
    expect((shared.json.bindings as Json[]).some((binding) => String(binding.title) === "Fixture App")).toBe(true);
    expect(await (context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"))).evaluate(
      (host) => chrome.permissions.contains({ origins: [host] }),
      pattern,
    )).toBe(true);

    const bound = await atc("bind", "--tab", String(tab?.tabId));
    expect(bound.json).toMatchObject({ ok: true, source: "extension", tabId: tab?.tabId });
    await panel.close();
  });
});
