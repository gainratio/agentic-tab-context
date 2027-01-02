/**
 * A throwaway browser with the real extension, the real background program and the real `atc`.
 * Everything lives in two temporary folders; nobody's own browser or settings are touched.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, type Page, type Worker, chromium } from "playwright-core";
import { NATIVE_HOST_NAME } from "../../src/contracts/extension.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";
import { EXTENSION_DIR, extensionIdFromKey, extensionManifest, hostManifest, writeLauncher } from "../../src/native/install.js";
import { type CliResult, type Json, cli, eventually } from "./cli.js";
import { grantExtensionHostAccess } from "./host-access.js";
import { Person } from "./person.js";

export const EXTENSION_ID = extensionIdFromKey(extensionManifest().key);

export interface World {
  home: string;
  atc: (...args: string[]) => Promise<CliResult>;
  context: BrowserContext;
  worker: Worker;
  person: Person;
  /** Open `url` in a new tab and share it from the popup; resolves with the page and its context id. */
  sharedTab(url: string): Promise<{ page: Page; ctx: string }>;
  close(): Promise<void>;
}

/** Chrome reads native hosts from `<user-data-dir>/NativeMessagingHosts`. */
export function registerHost(home: string, userDataDir: string): void {
  const paths = resolvePaths({ ATC_HOME: home });
  writeLauncher(paths);
  const dir = join(userDataDir, "NativeMessagingHosts");
  mkdirSync(dir, { recursive: true });
  const manifest = hostManifest(paths.nativeHost, false, [EXTENSION_ID], extensionManifest().geckoId);
  writeFileSync(join(dir, `${NATIVE_HOST_NAME}.json`), JSON.stringify(manifest));
}

export function launchWithExtension(userDataDir: string, extensionDir = EXTENSION_DIR): Promise<BrowserContext> {
  const executablePath = resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
  return chromium.launchPersistentContext(userDataDir, {
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
}

/** `access` is the site access the person has given already; the browser's own prompt can't be clicked in a hidden window. */
export async function openWorld(options: { access?: string[]; extensionDir?: string } = {}): Promise<World> {
  const home = mkdtempSync(join(tmpdir(), "atc-w-"));
  const userDataDir = mkdtempSync(join(tmpdir(), "atc-wp-"));
  registerHost(home, userDataDir);
  const atc = cli({ ATC_HOME: home });
  const context = await launchWithExtension(userDataDir, options.extensionDir);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await grantExtensionHostAccess(context, EXTENSION_ID, options.access ?? ["<all_urls>"]);
  const cdp = await context.browser()?.newBrowserCDPSession();
  if (cdp === undefined) throw new Error("this browser has no debug session");
  const person = new Person(context, cdp, worker);
  const close = async (): Promise<void> => {
    await atc("shutdown");
    await context.close();
    for (const dir of [home, userDataDir]) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  return { home, atc, context, worker, person, close, sharedTab: (url) => sharedTab({ atc, context, person }, url) };
}

async function sharedTab({ atc, context, person }: Pick<World, "atc" | "context" | "person">, url: string): Promise<{ page: Page; ctx: string }> {
  const page = await context.newPage();
  await page.goto(url);
  await person.share(page);
  const listed = await eventually(() => atc("bindings"), (result) => bindingAt(result, url) !== undefined);
  return { page, ctx: String(bindingAt(listed, url)?.context) };
}

function bindingAt(result: CliResult, url: string): Json | undefined {
  return (result.json.bindings as Json[] | undefined)?.find((binding) => binding.url === url);
}
