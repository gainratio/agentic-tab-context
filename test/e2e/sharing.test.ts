/**
 * Only the person shares a tab, whoever asks: real extension and real pages. Once with the real
 * atc, and once with another program in its place.
 */
import type { Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXTENSION_ACTIONS } from "../../src/contracts/extension.js";
import { type Json, eventually } from "../helpers/cli.js";
import { EXTENSION_ID, type World, openWorld } from "../helpers/extension-world.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { Impostor } from "../helpers/impostor.js";

let world: World;
let fixtures: FixtureServer;

beforeAll(async () => {
  fixtures = await startFixtureServer();
  world = await openWorld();
});

afterAll(async () => {
  await world?.close();
  await fixtures?.close();
});

const open = async (url: string): Promise<Page> => {
  const page = await world.context.newPage();
  await page.goto(url);
  return page;
};
const bindings = async (): Promise<Json[]> => (await world.atc("bindings")).json.bindings as Json[];

/** "bank" in the name is enough to count as a bank. Chromium opens every *.localhost name on this computer. */
const bankPage = (name = "mybank"): string => `${fixtures.baseUrl.replace("127.0.0.1", `${name}.localhost`)}/shop.html`;

describe("a tab on a sensitive site", () => {
  it("is shared from the popup only after a second yes", async () => {
    const page = await open(bankPage());
    const popup = await world.person.openPopup(page);
    await popup.click("Let my assistant use this tab");
    const box = await popup.waitFor("Share this sensitive tab?");
    for (const part of ["mybank.localhost", "Banking"]) expect(box).toContain(part);
    expect(await eventually(() => popup.outOfSight(), (parts) => parts.length === 0)).toEqual([]);
    expect(await bindings()).toEqual([]);

    await popup.click("Keep locked");
    expect(await bindings()).toEqual([]);

    await popup.click("Let my assistant use this tab");
    await popup.click("Share sensitive tab");
    await popup.waitFor("Your assistant can now use this tab");
    expect(await bindings()).toHaveLength(1);
    expect((await world.atc("inspect")).json.aria).toContain("Your shirts");
    await popup.close();
    await page.close();
  });

  it("stays locked when a shared tab goes there, until the person shares it again", async () => {
    const { page, ctx } = await world.sharedTab(`${fixtures.baseUrl}/shop.html?moves`);
    const sent = await world.atc("goto", bankPage(), "--context", ctx);
    expect(sent.json).toMatchObject({ ok: false, error: "ACTION_BLOCKED_SENSITIVE" });
    expect(page.url()).toContain("127.0.0.1");

    await page.goto(bankPage());
    expect((await world.atc("inspect", "--context", ctx)).json).toMatchObject({ ok: false, error: "ACTION_BLOCKED_SENSITIVE" });
    expect((await world.atc("screenshot", "--context", ctx)).json).toMatchObject({ ok: false, error: "ACTION_BLOCKED_SENSITIVE" });

    await world.person.share(page, "Share sensitive tab");
    expect((await world.atc("inspect", "--context", ctx)).json).toMatchObject({ ok: true });

    await page.goto(bankPage("otherbank"));
    expect((await world.atc("inspect", "--context", ctx)).json).toMatchObject({ ok: false, error: "ACTION_BLOCKED_SENSITIVE" });
    await page.close();
  });
});

describe("a tab that nobody shared", () => {
  it("shows atc its title and address, as the side panel says, and nothing more", async () => {
    const page = await open(`${fixtures.baseUrl}/shop.html?unshared`);
    const listed = (await world.atc("tabs", "unshared")).json.tabs as Json[];
    expect(listed).toMatchObject([{ url: page.url(), title: await page.title() }]);
    expect((await world.atc("bind", "--tab", String(listed[0]!.tabId))).json).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });
    await page.close();
  });
});

describe("a shared tab", () => {
  it.each([
    ["the extension's own page", `chrome-extension://${EXTENSION_ID}/popup/popup.html`],
    ["the browser's settings", "chrome://settings/"],
    ["a file on this computer", "file:///etc/hosts"],
  ])("can't be sent to %s", async (_what, address) => {
    const { page, ctx } = await world.sharedTab(`${fixtures.baseUrl}/pricing.html?sent`);
    const sent = await world.atc("goto", address, "--context", ctx);
    expect(sent.json).toMatchObject({ ok: false, error: "ACTION_BLOCKED_SENSITIVE" });
    expect(page.url()).toContain("pricing.html");
    await page.close();
  });
});

describe("another program in atc's place", () => {
  const COMMANDS: Record<string, Json> = {
    navigate: { url: "about:blank" }, back: {}, forward: {}, reload: {}, location: {}, screenshot: {},
    page: { op: { op: "inspect" } }, watch: {}, keepalive: { enabled: true },
  };
  let impostor: Impostor;

  beforeAll(async () => {
    impostor = await Impostor.replace(world);
  });

  afterAll(async () => {
    await impostor?.close();
  });

  it("can't read or use a tab nobody shared", async () => {
    expect([...Object.keys(COMMANDS), "unwatch"].sort()).toEqual([...EXTENSION_ACTIONS].sort());
    const page = await open(`${fixtures.baseUrl}/shop.html?private`);
    const tab = await impostor.tabAt(page.url());
    for (const [action, payload] of Object.entries(COMMANDS)) {
      expect(await impostor.command(tab, action, payload), action).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });
    }
    expect(page.url()).toContain("private");
    await page.close();
  });

  it("can't share one by saying that somebody did", async () => {
    const page = await open(`${fixtures.baseUrl}/shop.html?claimed`);
    const tab = await impostor.tabAt(page.url());
    for (const type of ["pinned", "shared"]) impostor.say({ type, id: 1, ok: true, context: "ctx_0001" });
    for (const type of ["atc:share", "atc:pin"]) impostor.say({ type, tabId: tab });
    expect(await impostor.command(tab, "page", { op: { op: "inspect" } })).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });
    await page.close();
  });

  it("loses a tab the moment the person stops sharing it, even if it doesn't answer", async () => {
    const page = await open(`${fixtures.baseUrl}/pricing.html?stopped`);
    const tab = await impostor.tabAt(page.url());
    await world.person.share(page);
    expect(await impostor.command(tab, "page", { op: { op: "inspect" } })).toMatchObject({ ok: true });

    const panel = await open(`chrome-extension://${EXTENSION_ID}/sidepanel/index.html`);
    await panel.locator(`[data-tab-id="${tab}"] button[data-unshare-tab]`).click();
    await impostor.next(({ type }) => type === "unshare");
    expect(await impostor.command(tab, "page", { op: { op: "inspect" } })).toMatchObject({ ok: false, error: "TAB_NOT_SHARED" });
    await panel.close();
    await page.close();
  });
});
