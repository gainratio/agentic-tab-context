/**
 * Real extension, real daemon: an agent cannot bind a tab the person has not
 * shared. Only the real side panel can add it, and it asks for per-origin host
 * access at that consent point.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type CliResult, type Json, eventually } from "../helpers/cli.js";
import { EXTENSION_ID, type World, openWorld } from "../helpers/extension-world.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { grantExtensionHostAccess } from "../helpers/host-access.js";

declare const chrome: { permissions: { contains(query: { origins: string[] }): Promise<boolean> } };

let world: World;
let fixtures: FixtureServer;

beforeAll(async () => {
  fixtures = await startFixtureServer();
  world = await openWorld({ access: [] });
  await (await world.context.newPage()).goto(`${fixtures.baseUrl}/app.html`);
});

afterAll(async () => {
  await world?.close();
  await fixtures?.close();
});

const tabsOf = (result: CliResult): Json[] => (result.json.tabs as Json[] | undefined) ?? [];
const sharesFixture = (result: CliResult): boolean => ((result.json.bindings as Json[] | undefined) ?? []).some(({ title }) => title === "Fixture App");

describe("real-extension share consent", () => {
  it("refuses an agent bind until the real side panel shares the tab", async () => {
    const { atc, context, worker } = world;
    const listed = await eventually(() => atc("tabs", "--query", "Fixture App", "--browser", "chromium"), (result) => tabsOf(result).length === 1);
    const tab = String(tabsOf(listed)[0]?.tabId);
    expect((await atc("bind", "--tab", tab)).json).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });

    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${EXTENSION_ID}/sidepanel/index.html`);
    await panel.locator("#tab-list [data-tab-id]").first().waitFor({ state: "visible", timeout: 20_000 });
    const row = panel.locator("#tab-list [data-tab-id]").filter({ hasText: "Fixture App" }).first();
    await row.locator("[data-select-id]").check();
    await panel.locator("#share-selected").click();
    await grantExtensionHostAccess(context, EXTENSION_ID, ["<all_urls>"]);
    await panel.bringToFront();
    await panel.locator("#inline-share").click();

    expect(sharesFixture(await eventually(() => atc("bindings"), sharesFixture))).toBe(true);
    const pattern = `http://${new URL(fixtures.baseUrl).hostname}/*`;
    expect(await worker.evaluate((host) => chrome.permissions.contains({ origins: [host] }), pattern)).toBe(true);
    expect((await atc("bind", "--tab", tab)).json).toMatchObject({ ok: true, source: "extension", tabId: tab });
    await panel.close();
  });
});
