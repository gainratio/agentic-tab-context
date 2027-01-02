/**
 * `--within "Red shirt"`: the control in that row, or nothing at all. Real command line, real
 * background program, and both ways of driving a page: the extension and a window that atc opens.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Atc } from "../helpers/cli.js";
import type { World } from "../helpers/extension-world.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { type BothRoutes, ROUTES, openBothRoutes } from "../helpers/routes.js";

let fixtures: FixtureServer;
let files: string;
let routes: BothRoutes;
let world: World;

beforeAll(async () => {
  fixtures = await startFixtureServer();
  files = mkdtempSync(join(tmpdir(), "atc-wi-"));
  writeFileSync(join(files, "photo.png"), "not really a photo");
  routes = await openBothRoutes(`${fixtures.baseUrl}/rows.html`);
  world = routes.world;
});

afterAll(async () => {
  await routes?.close();
  await fixtures?.close();
  rmSync(files, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe.each(ROUTES)("in %s", (route) => {
  const atc: Atc = (...args) => routes.atc[route](...args);
  /** What the page says has happened to it. */
  const done = async (): Promise<string | undefined> => /- text: (.+ \(.+\);)/.exec(String((await atc("inspect")).json.aria))?.[1];

  beforeEach(async () => {
    expect((await atc("goto", `${fixtures.baseUrl}/rows.html?${Math.random()}`)).json).toMatchObject({ ok: true });
  });

  it.each([
    ["clicks", ["click", "--role", "button", "--name", "Edit", "--within", "Red shirt"], "Edit (Red shirt);", "Edit"],
    ["types", ["type", "--label", "Amount", "--within", "Red shirt", "--value", "3"], "3 (Red shirt);", "Amount"],
    ["chooses", ["select", "--role", "combobox", "--within", "Red shirt", "--value", "M"], "M (Red shirt);", "Size"],
    ["uploads", ["upload", "photo.png", "--label", "Photo", "--within", "Red shirt"], "photo.png (Red shirt);", "Photo"],
    ["ignores the case", ["click", "--text", "Edit", "--within", "red SHIRT"], "Edit (Red shirt);", "Edit"],
    ["counts inside the row", ["click", "--text", "Edit", "--within", "White shirt", "--nth", "1"], "Edit (White shirt);", "Edit"],
  ])("%s in the row that shows the text and nowhere else, and says what it used", async (_what, args, expected, name) => {
    const acting = atc(...args.map((arg) => (arg === "photo.png" ? join(files, arg) : arg)));
    if (route === "a shared tab" && args[0] === "upload") await (await world.person.asked()).click("Allow once");
    const row = /\((.+)\)/.exec(expected)![1]!;
    expect((await acting).json).toMatchObject({ ok: true, matched: 1, control: { name, row: expect.stringContaining(row) } });
    expect(await done()).toBe(expected);
  });

  it.each([
    ["the row has no such button", "Red shirt", "Delete", "TARGET_NOT_FOUND", 'within="Red shirt"'],
    ["the row has two of them", "White shirt", "Edit", "AMBIGUOUS_TARGET", "--nth"],
    ["two rows show the text", "Grey shirt", "Edit", "AMBIGUOUS_TARGET", '2 rows show "Grey shirt"'],
    ["no row shows the text", "Pink shirt", "Edit", "TARGET_NOT_FOUND", '"Pink shirt"'],
    ["only part of a word fits", "lue shirt", "Edit", "TARGET_NOT_FOUND", '"lue shirt"'],
  ])("does nothing and says so when %s", async (_what, text, name, error, said) => {
    const { json } = await atc("click", "--role", "button", "--name", name, "--within", text);
    expect(json).toMatchObject({ ok: false, error });
    expect(json.message).toContain(said);
    expect(await done()).toBeUndefined();
  });
});

describe("a risky click in a row", () => {
  it("shows the person the row that was meant, and only works that one", async () => {
    const { page, ctx } = await world.sharedTab(`${fixtures.baseUrl}/shop.html`);
    const clicking = world.atc("click", "--role", "button", "--name", "Delete", "--within", "Red shirt", "--context", ctx);
    const box = await world.person.asked();
    expect(await box.text()).toContain("Red shirt");
    await box.click("Allow once");
    expect((await clicking).json).toMatchObject({ ok: true, approved: true });
    expect(await page.locator("#done").innerText()).toBe("Delete (Red shirt);");
  });
});
