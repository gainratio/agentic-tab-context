/**
 * Risky clicks need the person: real command line, real background program, real extension, real
 * page. The person answers in the extension's own popup, which opens by itself.
 */
import type { Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { eventually } from "../helpers/cli.js";
import { type World, openWorld } from "../helpers/extension-world.js";

let world: World;
let fixtures: FixtureServer;
let page: Page;

const done = (): Promise<string> => page.locator("#done").innerText();
const click = (name: string, ...more: string[]) => world.atc("click", "--role", "button", "--name", name, ...more);

beforeAll(async () => {
  fixtures = await startFixtureServer();
  world = await openWorld();
  ({ page } = await world.sharedTab(`${fixtures.baseUrl}/shop.html`));
});

afterAll(async () => {
  await world?.close();
  await fixtures?.close();
});

beforeEach(async () => {
  await page.reload();
});

describe("a click that can't be undone", () => {
  it("shows the person the whole question at once", async () => {
    const running = click("Delete", "--nth", "0");
    const box = await world.person.asked();
    const hidden = await eventually(() => box.outOfSight(), (parts) => parts.length === 0);
    await box.click("Don't allow");
    await running;
    expect(hidden).toEqual([]);
  });

  it("waits for the person, and happens once they allow it", async () => {
    const running = click("Delete", "--nth", "0");
    const box = await world.person.asked();
    const shown = await box.text();
    for (const part of ["Delete", "Red shirt", "Shirt shop", "127.0.0.1"]) expect(shown).toContain(part);
    expect(await done()).toBe("");

    await box.click("Allow once");
    expect((await running).json).toMatchObject({ ok: true, matched: 1, approved: true });
    expect(await done()).toBe("Delete (Red shirt);");
  });

  it("does nothing when the person says no", async () => {
    const running = click("Pay");
    const box = await world.person.asked();
    await box.click("Don't allow");
    expect((await running).json).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    expect(await done()).toBe("");
  });

  it("asks about a button in another language", async () => {
    const running = click("Bezahlen");
    const box = await world.person.asked();
    expect(await box.text()).toContain("Bezahlen");
    await box.click("Don't allow");
    expect((await running).json).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    expect(await done()).toBe("");
  });

  it("asks about any button beside a card number, whatever it says", async () => {
    await page.goto(`${fixtures.baseUrl}/checkout.html`);
    const running = click("Weiter");
    const box = await world.person.asked();
    expect(await box.text()).toContain("This page takes payments");
    await box.click("Don't allow");
    expect((await running).json).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    expect(await done()).toBe("");
    await page.goto(`${fixtures.baseUrl}/shop.html`);
  });

  it("asks about the Delete key with nothing focused, because the page may delete whatever is picked", async () => {
    await page.evaluate(() => addEventListener("keydown", ({ key }) => document.getElementById("done")?.append(key)));
    const running = world.atc("press", "Delete");
    const box = await world.person.asked();
    expect(await box.text()).toMatch(/wants to press Delete\n/);
    expect(await done()).toBe("");
    await box.click("Allow once");
    expect((await running).json).toMatchObject({ ok: true, approved: true });
    expect(await done()).toBe("Delete");
  });

  it("doesn't ask about a harmless button", async () => {
    expect((await click("Show sizes")).json).toMatchObject({ ok: true, matched: 1 });
    expect(await done()).toBe("Show sizes;");
  });
});
