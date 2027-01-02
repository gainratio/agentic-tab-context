/**
 * The browser takes at most 1 MiB in one message. Files up to the promised 8 MiB have to arrive all
 * the same, and whatever is too big is refused by itself: the tab stays shared, and atc stays usable.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sendRequest } from "../../src/cli/client.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import type { CliResult, Json } from "../helpers/cli.js";
import { EXTENSION_ID, type World, openWorld } from "../helpers/extension-world.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { grantExtensionHostAccess } from "../helpers/host-access.js";

const MIB = 1024 * 1024;

let fixtures: FixtureServer;
let world: World;
let folder: string;
let page: Page;
let ctx: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "atc-big-"));
  fixtures = await startFixtureServer();
  world = await openWorld();
});

afterAll(async () => {
  await world?.close();
  await fixtures?.close();
  rmSync(folder, { recursive: true, force: true });
});

beforeEach(async () => {
  ({ page, ctx } = await world.sharedTab(`${fixtures.baseUrl}/photo.html`));
});

afterEach(async () => {
  const { json } = await world.atc("bindings");
  await page.close();
  expect((json.bindings as Json[]).map(({ context }) => context), "the tab is still shared").toEqual([ctx]);
});

/** A file that can't be made smaller, and how the page reports it once it has arrived unchanged. */
function photo(bytes: number): { path: string; arrived: string } {
  const content = randomBytes(bytes);
  const name = `holiday-${bytes}.jpg`;
  writeFileSync(join(folder, name), content);
  return { path: join(folder, name), arrived: `${name} ${createHash("sha256").update(content).digest("hex")}` };
}

const upload = (path: string): Promise<CliResult> => world.atc("upload", path, "--label", "Photo", "--context", ctx);

describe("a file for a shared tab", () => {
  it.each([["just over what fits in one message", 800_000], ["of 8 MiB", 8 * MIB]])("%s arrives unchanged", async (_what, bytes) => {
    const { path, arrived } = photo(bytes);
    const running = upload(path);
    await (await world.person.asked()).click("Allow once");
    expect((await running).json).toMatchObject({ ok: true, approved: true });
    await page.getByText(arrived).waitFor({ timeout: 5_000 });
  });

  it.each([
    ["over 8 MiB", () => photo(8 * MIB + 1).path, /8 MiB/],
    ["that is a folder", () => folder, /folder/],
    ["that doesn't exist", () => join(folder, "nowhere.jpg"), /nowhere\.jpg/],
  ])("%s is refused before the person is asked", async (_what, path, why) => {
    expect((await upload(path())).json).toMatchObject({ ok: false, error: "INVALID_ARGUMENT", message: expect.stringMatching(why) });
    expect(await world.person.surface("popup/popup.html")).toBeNull();
  });
});

describe("an answer or a command that is too big", () => {
  it("a screenshot is refused with its size, and a smaller one works", async () => {
    await grantExtensionHostAccess(world.context, EXTENSION_ID, ["<all_urls>"]);
    await page.bringToFront();
    await page.setViewportSize({ width: 2600, height: 1800 });
    await page.evaluate("noise()");
    const { json } = await world.atc("screenshot", "--context", ctx);
    expect(json).toMatchObject({ ok: false, error: "ACTION_FAILED", message: expect.stringMatching(/\d+ bytes.*smaller/) });

    await page.setViewportSize({ width: 1200, height: 800 });
    expect((await world.atc("screenshot", "--context", ctx)).json).toMatchObject({ ok: true });
  });

  it("a text that is longer than one command can be is refused, and nothing is typed", async () => {
    const value = '"'.repeat(600_000); // Each one takes two bytes on the way. Linux doesn't let a command line carry this much.
    const typing = { method: "type", params: { target: { kind: "label", label: "Note" }, value, context: ctx } } as const;
    const answer = await sendRequest(typing, resolvePaths({ ATC_HOME: world.home }));
    expect(answer).toMatchObject({ ok: false, error: "INVALID_ARGUMENT", message: expect.stringContaining("1 MiB") });
    expect(await page.getByLabel("Note").inputValue()).toBe("");
  });
});
