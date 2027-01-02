/**
 * The headline flow, for real: Chromium with the atc extension loaded, native
 * messaging to the daemon, and separate `atc` processes driving a tab that was
 * already open and that the person shared. No browser is opened by atc.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROOT, type CliResult, type Json, eventually } from "../helpers/cli.js";
import { EXTENSION_ID, type World, openWorld } from "../helpers/extension-world.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { grantExtensionHostAccess } from "../helpers/host-access.js";

declare const chrome: {
  permissions: {
    getAll(): Promise<{ origins: string[]; permissions: string[] }>;
    contains(query: { origins: string[] }): Promise<boolean>;
  };
  tabs: {
    get(id: number): Promise<{ windowId: number }>;
    move(id: number, options: { windowId: number; index: number }): Promise<unknown>;
  };
  windows: {
    create(options: { tabId: number; focused?: boolean }): Promise<{ id?: number }>;
    remove(id: number): Promise<void>;
  };
};

let world: World;
let fixtures: FixtureServer;
let context: BrowserContext;
let page: Page;
let atc: World["atc"];

function fixtureHostPattern(): string {
  const url = new URL(fixtures.baseUrl);
  return `${url.protocol}//${url.hostname}/*`;
}

const HOST_SCOPE = ["<all_urls>"];
const grantHostAccess = (): Promise<void> => grantExtensionHostAccess(context, EXTENSION_ID, HOST_SCOPE);

const fixtureTabs = (): Promise<CliResult> => atc("tabs", "--query", "Fixture App", "--browser", "chromium");
const tabsOf = (result: CliResult): Json[] => (result.json.tabs as Json[] | undefined) ?? [];
const sharedIds = (): Promise<number[]> =>
  world.worker.evaluate('chrome.storage.session.get("atcShared").then(({ atcShared = [] }) => atcShared.map(([id]) => id))');

/** Share the tab from the popup, and resolve with its context. */
async function shareFromPopup(tab: Page): Promise<string> {
  await world.person.share(tab);
  const bound = await atc("bindings");
  return String((bound.json.bindings as Json[]).find((binding) => binding.url === tab.url())?.context);
}

beforeAll(async () => {
  fixtures = await startFixtureServer();
  world = await openWorld({ access: [] });
  ({ atc, context } = world);
  page = await context.newPage();
  await page.goto(`${fixtures.baseUrl}/app.html`);
});

afterAll(async () => {
  await world?.close();
  await fixtures?.close();
});

describe("browser extension end to end", () => {
  let ctx = "";

  it("loads with the pinned extension id that the native host allows", async () => {
    expect(world.worker.url()).toContain(`chrome-extension://${EXTENSION_ID}/`);
  });

  it("sees the already-open tab through native messaging", async () => {
    const listed = await eventually(fixtureTabs, (r) => tabsOf(r).length === 1);
    expect(tabsOf(listed)[0]).toMatchObject({ source: "extension", browser: "chromium", title: "Fixture App" });
    expect(String(tabsOf(listed)[0]?.tabId)).toMatch(/^ext:chromium-[0-9a-f]{8}:\d+$/);
  });

  it("installs with no site access, then grants only the fixture origin for later real operations", async () => {
    const installed = await world.worker.evaluate(() => chrome.permissions.getAll());
    expect(installed.origins).toEqual([]);
    expect([...installed.permissions].sort()).toEqual(["alarms", "nativeMessaging", "scripting", "sidePanel", "storage", "tabs"]);
    const pattern = fixtureHostPattern();
    await grantHostAccess();
    expect(await world.worker.evaluate((host) => chrome.permissions.contains({ origins: [host] }), pattern)).toBe(true);
  });

  it("uses that tab once the person has shared it, instead of opening a new one", async () => {
    const pagesBefore = context.pages().length;
    expect((await atc("bind", "Fixture App", "--browser", "chromium")).json).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });
    ctx = await shareFromPopup(page);
    expect((await atc("bind", "Fixture App", "--browser", "chromium")).json).toMatchObject({ ok: true, context: ctx, source: "extension", title: "Fixture App", reused: true });
    expect(context.pages().length).toBe(pagesBefore);
  });

  it("reads and operates the page across separate processes", async () => {
    expect((await atc("inspect")).json.aria).toContain('- heading "Fixture App"');
    expect((await atc("type", "--label", "Product Name", "--value", "Blue Shirt")).json).toMatchObject({ ok: true, matched: 1 });
    expect((await atc("select", "--label", "Environment", "--value", "Stage")).json).toMatchObject({ ok: true });
    const saved = await atc("click", "--role", "button", "--name", "Save");
    expect(saved.json).toMatchObject({ ok: true, matched: 1, effect: "dom_changed" });
    expect(await page.textContent("#status")).toBe("Saved: Blue Shirt");
    expect((await atc("click", "--role", "button", "--name", "Delete")).json).toMatchObject({ ok: false, error: "AMBIGUOUS_TARGET", matched: 2 });
    const deleting = atc("click", "--role", "button", "--name", "Delete", "--nth", "0");
    const box = await world.person.asked();
    expect(await page.getAttribute("body", "data-deleted")).toBeNull();
    await box.click("Allow once");
    expect((await deleting).json).toMatchObject({ ok: true, matched: 1, effect: "dom_changed", approved: true });
    expect(await page.getAttribute("body", "data-deleted")).toBe("1");
  });

  it("does not disclose existing or edited password values through CLI inspect", async () => {
    await page.evaluate(() => {
      const label = document.createElement("label");
      label.id = "password-fixture";
      label.textContent = "Password";
      const input = document.createElement("input");
      input.type = "password";
      input.value = "EXTENSION_PREFILLED_PASSWORD";
      label.append(input);
      document.body.append(label);
    });
    expect(String((await atc("inspect")).json.aria)).not.toContain("EXTENSION_PREFILLED_PASSWORD");
    await page.getByLabel("Password", { exact: true }).fill("EXTENSION_EDITED_PASSWORD");
    expect(String((await atc("inspect")).json.aria)).not.toContain("EXTENSION_EDITED_PASSWORD");
    await page.getByLabel("Password", { exact: true }).evaluate((element) => { (element as HTMLInputElement).type = "text"; });
    expect(String((await atc("inspect")).json.aria)).not.toContain("EXTENSION_EDITED_PASSWORD");
    await page.locator("#password-fixture").evaluate((element) => element.remove());
  });

  it("traverses closed shadow roots and marks them as such in inspect", async () => {
    await page.evaluate(() => {
      const host = document.createElement("div");
      host.id = "closed-host";
      document.body.append(host);
      host.attachShadow({ mode: "closed" }).innerHTML = "<p>Closed Secret</p><button>Closed Button</button>";
    });
    try {
      const inspected = await atc("inspect");
      expect(String(inspected.json.aria)).toContain("Closed Button");
      expect(inspected.json.unsupported).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "closed-shadow-root" })]));
    } finally {
      await page.locator("#closed-host").evaluate((element) => element.remove());
    }
  });

  it("masks secret fields for a default screenshot and removes the mask afterwards", async () => {
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.type = "password";
      input.id = "redact-fixture";
      input.style.cssText = "position:fixed;left:10px;top:10px;width:220px;height:48px;background:rgb(0,128,0);border:0;z-index:10";
      document.body.append(input);
    });
    try {
      const shot = await atc("screenshot");
      expect(shot.json).toMatchObject({ ok: true });
      expect(await page.locator("[data-atc-redact]").count()).toBe(0);
      const data = `data:image/png;base64,${readFileSync(String(shot.json.path)).toString("base64")}`;
      const pixel = await page.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const drawing = canvas.getContext("2d")!;
        drawing.drawImage(image, 0, 0);
        return [...drawing.getImageData(60, 30, 1, 1).data].slice(0, 3);
      }, data);
      expect(pixel).toEqual([17, 17, 17]);
    } finally {
      await page.locator("#redact-fixture").evaluate((element) => element.remove());
    }
  });

  it("leaves secret fields visible only with explicit --no-redact", async () => {
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.type = "password";
      input.id = "no-redact-fixture";
      input.style.cssText = "position:fixed;left:10px;top:10px;width:220px;height:48px;background:rgb(0,128,0);border:0;z-index:10";
      document.body.append(input);
    });
    try {
      const shot = await atc("screenshot", "--no-redact");
      expect(shot.json).toMatchObject({ ok: true, redacted: false });
      const data = `data:image/png;base64,${readFileSync(String(shot.json.path)).toString("base64")}`;
      const pixel = await page.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const drawing = canvas.getContext("2d")!;
        drawing.drawImage(image, 0, 0);
        return [...drawing.getImageData(60, 30, 1, 1).data].slice(0, 3);
      }, data);
      expect(pixel).toEqual([0, 128, 0]);
    } finally {
      await page.locator("#no-redact-fixture").evaluate((element) => element.remove());
    }
  });

  it("rejects unsupported full-page capture explicitly", async () => {
    expect((await atc("screenshot", "--full-page")).json).toMatchObject({ ok: false, error: "UNSUPPORTED_ACTION" });
  });

  it("keeps an exact extension binding separate from a managed tab at the same URL", async () => {
    const opened = await atc("open", "chromium", "--headless", "--profile", "identity-regression");
    const managed = String(opened.json.context);
    try {
      expect(opened.json).toMatchObject({ ok: true, browser: "chromium" });
      expect((await atc("goto", page.url(), "--context", managed)).json).toMatchObject({ ok: true });
      expect((await atc("type", "--context", managed, "--label", "Product Name", "--value", "MANAGED_IDENTITY_SENTINEL")).json).toMatchObject({ ok: true });
      const tabs = tabsOf(await fixtureTabs());
      const extensionTab = tabs.find((tab) => tab.source === "extension");
      expect(extensionTab).toBeDefined();
      expect((await atc("bind", "--tab", String(extensionTab?.tabId))).json).toMatchObject({ ok: true, context: ctx, source: "extension", reused: true });
      expect((await atc("inspect")).json).toMatchObject({ ok: false, error: "AMBIGUOUS_TARGET" });
      expect((await atc("type", "--context", ctx, "--label", "Product Name", "--value", "EXTENSION_IDENTITY_SENTINEL")).json).toMatchObject({ ok: true });
      expect(await page.getByLabel("Product Name", { exact: true }).inputValue()).toBe("EXTENSION_IDENTITY_SENTINEL");
      expect(String((await atc("inspect", "--context", ctx)).json.aria)).toContain("EXTENSION_IDENTITY_SENTINEL");
      const managedAria = String((await atc("inspect", "--context", managed)).json.aria);
      expect(managedAria).toContain("MANAGED_IDENTITY_SENTINEL");
      expect(managedAria).not.toContain("EXTENSION_IDENTITY_SENTINEL");
    } finally {
      await atc("close", "--context", managed);
      await atc("use", ctx);
    }
  });

  it("reconciles a shared tab moved to another window without losing its binding", async () => {
    const worker = context.serviceWorkers()[0]!;
    const tab = tabsOf(await fixtureTabs()).find((entry) => entry.source === "extension");
    const rawTabId = Number(String(tab?.tabId).split(":").at(-1));
    const before = await worker.evaluate(async (id) => (await chrome.tabs.get(id)).windowId, rawTabId);
    const newWindowId = await worker.evaluate(async (id) => {
      const created = await chrome.windows.create({ tabId: id, focused: false });
      return created.id;
    }, rawTabId);
    try {
      expect((await atc("inspect", "--context", ctx)).json).toMatchObject({ ok: true });
      await eventually(fixtureTabs, (result) => tabsOf(result).some((entry) => String(entry.tabId).endsWith(`:${rawTabId}`)));
      expect((await atc("inspect", "--context", ctx)).json).toMatchObject({ ok: true });
    } finally {
      await worker.evaluate(async ({ id, windowId, extraWindowId }) => {
        await chrome.tabs.move(id, { windowId, index: 0 });
        if (typeof extraWindowId === "number") await chrome.windows.remove(extraWindowId).catch(() => undefined);
      }, { id: rawTabId, windowId: before, extraWindowId: newWindowId });
      await atc("use", ctx);
    }
  });

  it("masks canvas, video, and cross-origin iframe regions in default screenshots", async () => {
    const other = await startFixtureServer();
    try {
      await page.evaluate((cross) => {
        document.body.innerHTML = "";
        const canvas = document.createElement("canvas");
        canvas.width = 100; canvas.height = 60;
        canvas.style.cssText = "position:fixed;left:0;top:0;width:200px;height:60px;background:rgb(0,200,0);z-index:1";
        const video = document.createElement("video");
        video.style.cssText = "position:fixed;left:0;top:80px;width:200px;height:60px;background:rgb(0,0,200);z-index:1";
        const frame = document.createElement("iframe");
        frame.id = "mask-frame";
        frame.src = `${cross}/pricing.html`;
        frame.style.cssText = "position:fixed;left:0;top:160px;width:200px;height:60px;border:0;z-index:1";
        document.body.append(canvas, video, frame);
      }, other.baseUrl);
      await page.waitForFunction(() => Boolean((document.querySelector("#mask-frame") as HTMLIFrameElement | null)?.contentWindow));
      const shot = await atc("screenshot");
      expect(shot.json).toMatchObject({ ok: true, redacted: true });
      const data = `data:image/png;base64,${readFileSync(String(shot.json.path)).toString("base64")}`;
      for (const [x, y] of [[50, 30], [50, 110], [50, 190]] as Array<[number, number]>) {
        const pixel = await page.evaluate(async ({ url, x, y }) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width; canvas.height = image.height;
          const drawing = canvas.getContext("2d")!;
          drawing.drawImage(image, 0, 0);
          return [...drawing.getImageData(x, y, 1, 1).data].slice(0, 3);
        }, { url: data, x, y });
        expect(pixel).toEqual([17, 17, 17]);
      }
      expect(await page.locator("[data-atc-redact]").count()).toBe(0);
    } finally {
      await other.close();
      await page.goto(`${fixtures.baseUrl}/app.html`);
    }
  });

  it("doesn't count a tab as shared when the page first has to be reloaded", async () => {
    const legacy = await context.newPage();
    try {
      await legacy.goto(`${fixtures.baseUrl}/app.html?legacy-upgrade`);
      await legacy.evaluate('globalThis.__atcAgent = { version: 1, store: { watching: true, console: [], network: [] }, record() {} };');
      const sharedBefore = await sharedIds();
      const popup = await world.person.openPopup(legacy);
      await popup.click("Let my assistant use this tab");
      await popup.waitFor("ATC_RELOAD_REQUIRED");
      await popup.close();
      expect(await sharedIds()).toEqual(sharedBefore);
      await legacy.reload();
      expect(await legacy.evaluate('typeof globalThis.__atcAgent')).toBe("undefined");
    } finally {
      await legacy.close();
      await atc("use", ctx);
    }
  });

  it("reports console messages and failed requests", async () => {
    await atc("click", "--role", "button", "--name", "Break");
    const logs = await eventually(() => atc("console"), (r) => JSON.stringify(r.json.entries).includes("boom"));
    expect(JSON.stringify(logs.json.entries)).toContain("boom");
    const network = await atc("network");
    expect((network.json.entries as Json[]).find((e) => String(e.url).endsWith("/missing.json"))).toMatchObject({ status: 404 });
  });

  it("stops sharing and capture on close, and starts fresh when the person shares it again", async () => {
    expect((await atc("close", "--context", ctx)).json).toMatchObject({ ok: true });
    await page.evaluate('console.log("while-unbound");');
    expect(await page.evaluate('({ watching: __atcAgent.store.watching, console: __atcAgent.store.console.length, network: __atcAgent.store.network.length })')).toEqual({ watching: false, console: 0, network: 0 });
    expect(await sharedIds()).toEqual([]);
    const before = ctx;
    ctx = await shareFromPopup(page);
    expect(ctx).not.toBe(before);
    await page.evaluate('console.log("after-rebind");');
    const text = JSON.stringify((await atc("console")).json.entries);
    expect(text).toContain("after-rebind");
    expect(text).not.toMatch(/while-unbound|boom/);
  });

  it("asks the person before it leaves a page with something typed in it", async () => {
    expect((await atc("type", "--label", "Product Name", "--value", "unsaved draft")).json).toMatchObject({ ok: true });
    const leaving = atc("goto", "/pricing.html");
    const box = await world.person.asked();
    expect(await box.text()).toContain("isn't saved");
    expect(page.url()).toContain("/app.html");
    await box.click("Allow once");
    expect((await leaving).json).toMatchObject({ ok: true, title: "Pricing" });
    expect((await atc("back")).json).toMatchObject({ ok: true, title: "Fixture App" });
    const shot = await atc("screenshot");
    expect(shot.json).toMatchObject({ ok: true });
    expect(existsSync(String(shot.json.path)) && statSync(String(shot.json.path)).size > 0).toBe(true);
  });

  it("asks the person before it sends a form, and reports what changed", async () => {
    await page.evaluate(() => {
      const form = document.createElement("form");
      form.id = "confirm-fixture";
      form.onsubmit = (event) => {
        event.preventDefault();
        document.body.dataset.submitted = "1";
      };
      form.innerHTML = '<label for="confirm-note">Note</label><input id="confirm-note"><button type="submit">Publish report</button>';
      document.body.append(form);
    });
    const sending = atc("click", "--role", "button", "--name", "Publish report");
    const box = await world.person.asked();
    expect(await page.getAttribute("body", "data-submitted")).toBeNull();
    await box.click("Allow once");
    expect((await sending).json).toMatchObject({ ok: true, matched: 1, effect: "dom_changed", approved: true });
    expect(await page.getAttribute("body", "data-submitted")).toBe("1");
    await page.reload();
  });

  it("reports the extension as connected in doctor", async () => {
    const report = await atc("doctor");
    expect((report.json.extension as { connected: Json[] }).connected).toEqual([expect.objectContaining({ browser: "chromium" })]);
  });

  it("keeps concurrent screenshots attached to their own shared tabs", async () => {
    const first = await world.sharedTab(`${fixtures.baseUrl}/app.html?capture=0`);
    const second = await world.sharedTab(`${fixtures.baseUrl}/app.html?capture=1`);
    const colors = [[18, 52, 86], [86, 52, 18]];
    const ids = [first.ctx, second.ctx];
    try {
      for (const [index, tab] of [first.page, second.page].entries()) {
        await tab.evaluate(({ index, color }) => {
          document.title = `Capture ${index}`;
          document.body.innerHTML = "";
          document.body.style.background = `rgb(${color.join(",")})`;
          document.documentElement.style.background = `rgb(${color.join(",")})`;
        }, { index, color: colors[index]! });
      }
      const shots = await Promise.all(ids.map((id) => atc("screenshot", "--context", id)));
      expect(shots.map((shot) => shot.json.ok), JSON.stringify(shots)).toEqual([true, true]);
      for (const [index, shot] of shots.entries()) {
        const data = `data:image/png;base64,${readFileSync(String(shot.json.path)).toString("base64")}`;
        const pixel = await page.evaluate(async (url) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width; canvas.height = image.height;
          const drawing = canvas.getContext("2d")!;
          drawing.drawImage(image, 0, 0);
          return [...drawing.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1).data].slice(0, 3);
        }, data);
        expect(pixel).toEqual(colors[index]);
      }
    } finally {
      for (const id of ids) await atc("close", "--context", id);
      await first.page.close(); await second.page.close();
      await atc("use", ctx);
    }
  });

  it("ends sharing when the daemon dies, and starts fresh once the person shares it again", async () => {
    const report = await atc("doctor");
    const daemon = report.json.daemon as { pid: number; home: string };
    expect(daemon.home).toBe(world.home);
    expect(Number.isSafeInteger(daemon.pid) && daemon.pid > 0 && daemon.pid !== process.pid).toBe(true);
    process.kill(daemon.pid, "SIGKILL");
    const stopped = await eventually(() => page.evaluate<{ watching: boolean; console: number; network: number }>('({ watching: __atcAgent.store.watching, console: __atcAgent.store.console.length, network: __atcAgent.store.network.length })'), (state) => !state.watching);
    expect(stopped).toEqual({ watching: false, console: 0, network: 0 });
    expect(await sharedIds()).toEqual([]);
    await page.reload();
    expect(await page.evaluate('typeof globalThis.__atcAgent')).toBe("undefined");
    const listed = await eventually(fixtureTabs, (r) => tabsOf(r).some((tab) => tab.source === "extension"));
    const tab = tabsOf(listed).find((entry) => entry.source === "extension");
    expect((await atc("bind", "--tab", String(tab?.tabId))).json).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });
    ctx = await shareFromPopup(page);
    await page.evaluate('console.log("after-daemon-reconnect")');
    expect(JSON.stringify((await atc("console")).json.entries)).toContain("after-daemon-reconnect");
  });

  it("closes the context when the user closes the tab", async () => {
    await page.close();
    const current = await eventually(() => atc("current"), (r) => r.json.ok === false);
    expect(current.json).toMatchObject({ ok: false, error: "NO_CURRENT_CONTEXT" });
    expect((await atc("inspect", "--context", ctx)).json).toMatchObject({ ok: false, error: "CONTEXT_CLOSED" });
  });
});

/**
 * The real side panel, inside the real extension, driving the real daemon over
 * native messaging: share -> bindings -> activate -> unshare. This is the
 * integration the mocked sidepanel DOM test cannot prove.
 */
describe("side panel end to end", () => {
  it("shares, activates, and unshares a live tab through the real panel", async () => {
    const fixture = await context.newPage();
    await fixture.goto(`${fixtures.baseUrl}/pricing.html?sidepanel`);
    const listed = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings));
    for (const binding of (listed.json.bindings as Json[] | undefined) ?? []) {
      await atc("close", "--context", String(binding.context));
    }

    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${EXTENSION_ID}/sidepanel/index.html`);
    await panel.locator("#tab-list [data-tab-id]").first().waitFor({ state: "visible", timeout: 20_000 });
    const row = panel.locator("#tab-list [data-tab-id]").filter({ hasText: "Pricing" }).first();
    await row.locator("[data-select-id]").check();
    await panel.locator("#share-selected").click();
    await grantHostAccess();
    await panel.bringToFront();
    await panel.locator("#inline-share").click();

    const shared = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && (r.json.bindings as Json[]).some((binding) => String(binding.title) === "Pricing"));
    const binding = (shared.json.bindings as Json[]).find((entry) => String(entry.title) === "Pricing");
    expect(binding).toMatchObject({ source: "extension", current: false });

    await row.locator("[data-row-main]").click();
    const activated = await eventually(() => atc("current"), (r) => r.json.context === binding?.context);
    expect(activated.json).toMatchObject({ context: binding?.context });

    await row.locator("[data-keepalive-tab]").click();
    const kaStatus = await eventually(
      () => atc("keepalive", "status", "-c", String(binding?.context)),
      (r) => r.json.keepAlive === true,
    );
    expect(kaStatus.json).toMatchObject({ ok: true, context: binding?.context, keepAlive: true, sessionExpired: false });
    const worker = context.serviceWorkers()[0]!;
    const rawTabId = Number(String(binding?.tabId).split(":").pop());
    const swState = await worker.evaluate(async (tabId: number) => {
      const tab = await (globalThis as unknown as { chrome: { tabs: { get(id: number): Promise<{ autoDiscardable?: boolean }> } } }).chrome.tabs.get(tabId);
      const alarm = await (globalThis as unknown as { chrome: { alarms: { get(name: string): Promise<{ name: string } | undefined> } } }).chrome.alarms.get("atc-keepalive");
      return { autoDiscardable: tab.autoDiscardable, alarmName: alarm?.name ?? null };
    }, rawTabId);
    expect(swState).toEqual({ autoDiscardable: false, alarmName: "atc-keepalive" });

    await row.locator("button[data-unshare-tab]").click();
    const unshared = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && !(r.json.bindings as Json[]).some((entry) => entry.context === binding?.context));
    expect((unshared.json.bindings as Json[]).some((entry) => entry.context === binding?.context)).toBe(false);
    expect(await worker.evaluate((host) => chrome.permissions.contains({ origins: [host] }), fixtureHostPattern())).toBe(false);
    const cleaned = await worker.evaluate(async (tabId: number) => {
      const tab = await (globalThis as unknown as { chrome: { tabs: { get(id: number): Promise<{ autoDiscardable?: boolean }> } } }).chrome.tabs.get(tabId);
      const alarm = await (globalThis as unknown as { chrome: { alarms: { get(name: string): Promise<{ name: string } | undefined> } } }).chrome.alarms.get("atc-keepalive");
      return { autoDiscardable: tab.autoDiscardable, alarmName: alarm?.name ?? null };
    }, rawTabId);
    expect(cleaned).toEqual({ autoDiscardable: true, alarmName: null });

    await row.locator("[data-select-id]").check();
    await panel.locator("#share-selected").click();
    await grantHostAccess();
    await panel.bringToFront();
    await panel.locator("#inline-share").click();
    await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && (r.json.bindings as Json[]).length === 1);

    await fixture.close();
    const closed = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && (r.json.bindings as Json[]).length === 0);
    expect(closed.json.bindings).toEqual([]);
    await eventually(() => panel.locator("#tab-list [data-tab-id]").filter({ hasText: "Pricing" }).count(), (count) => count === 0);
    await panel.close();
  });
});

describe("sensitive origins end to end", () => {
  it("refuses an agent bind to a local file tab", async () => {
    const filePage = await context.newPage();
    try {
      await filePage.goto(`file://${join(ROOT, "test/fixtures/app.html")}`);
      const listed = await eventually(() => atc("tabs", "--query", "Fixture App"), (r) => tabsOf(r).some((tab) => String(tab.url).startsWith("file:")));
      const tab = tabsOf(listed).find((entry) => String(entry.url).startsWith("file:"));
      expect(tab).toBeDefined();
      const blocked = await atc("bind", "--tab", String(tab?.tabId));
      expect(blocked.json).toMatchObject({ ok: false, error: "ACTION_BLOCKED_SENSITIVE" });
      expect(String(blocked.json.message)).not.toContain("app.html");
    } finally {
      await filePage.close();
    }
  });
});

describe("multi-tab side panel end to end", () => {
  it("shares two tabs, activates one, and removes only the closed tab", async () => {
    const first = await context.newPage();
    const second = await context.newPage();
    await first.goto(`${fixtures.baseUrl}/app.html?multi=first`);
    await second.goto(`${fixtures.baseUrl}/pricing.html?multi=second`);
    const listed = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings));
    for (const binding of (listed.json.bindings as Json[] | undefined) ?? []) {
      await atc("close", "--context", String(binding.context));
    }

    for (const open of context.pages()) {
      if (open !== first && open !== second) await open.close();
    }
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${EXTENSION_ID}/sidepanel/index.html`);
    await panel.locator("#tab-list [data-tab-id]").first().waitFor({ state: "visible", timeout: 20_000 });
    const selectable = panel.locator("#tab-list [data-select-id]");
    await eventually(() => selectable.count(), (count) => count >= 2);
    const count = await selectable.count();
    for (let index = 0; index < count; index += 1) await selectable.nth(index).check();
    await panel.locator("#share-selected").click();
    await grantHostAccess();
    await panel.bringToFront();
    await panel.locator("#share-confirm").click();

    const shared = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && (r.json.bindings as Json[]).length === 2);
    const bindings = shared.json.bindings as Json[];
    expect(bindings.map((entry) => entry.title).sort()).toEqual(["Fixture App", "Pricing"]);

    const pricingRow = panel.locator("#tab-list [data-tab-id]").filter({ hasText: "Pricing" }).first();
    await pricingRow.locator("[data-row-main]").click();
    const pricing = bindings.find((entry) => entry.title === "Pricing");
    await eventually(() => atc("current"), (r) => r.json.context === pricing?.context);

    const pricingRawId = Number(String(pricing?.tabId).split(":").at(-1));
    await panel.evaluate(async (tabId) => {
      const browserChrome = (globalThis as unknown as { chrome: { tabs: { move(id: number, options: { index: number }): Promise<unknown> } } }).chrome;
      await browserChrome.tabs.move(tabId, { index: 0 });
    }, pricingRawId);
    const moved = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && (r.json.bindings as Json[]).length === 2);
    expect((moved.json.bindings as Json[]).map((entry) => entry.title).sort()).toEqual(["Fixture App", "Pricing"]);
    expect((moved.json.bindings as Json[]).find((entry) => entry.title === "Pricing")?.context).toBe(pricing?.context);

    await second.close();
    const remaining = await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && (r.json.bindings as Json[]).length === 1);
    expect((remaining.json.bindings as Json[])[0]).toMatchObject({ title: "Fixture App" });

    await first.close();
    await eventually(() => atc("bindings"), (r) => Array.isArray(r.json.bindings) && (r.json.bindings as Json[]).length === 0);
    await panel.close();
  });
});
