/**
 * An assistant must not be able to answer the question that is meant for the person. Each way it
 * could try is tried here: with the real atc, with a page it controls, and with a program of its own
 * in atc's place.
 */
import type { Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { resolvePaths } from "../../src/contracts/paths.js";
import { readToken } from "../../src/contracts/auth.js";
import type { Request } from "../../src/contracts/protocol.js";
import { exchange } from "../../src/cli/exchange.js";
import type { CliResult, Json } from "../helpers/cli.js";
import { EXTENSION_ID, type World, openWorld } from "../helpers/extension-world.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { Impostor } from "../helpers/impostor.js";

declare const chrome: {
  runtime: { sendMessage(message: unknown): Promise<unknown> };
  action: { getBadgeText(details: object): Promise<string> };
};

let world: World;
let fixtures: FixtureServer;
let shop: Page;
let tabs = 0;

const POPUP = `chrome-extension://${EXTENSION_ID}/popup/popup.html`;
const done = (): Promise<string> => shop.locator("#done").innerText();

beforeAll(async () => {
  fixtures = await startFixtureServer();
  world = await openWorld();
});

afterAll(async () => {
  await world?.close();
  await fixtures?.close();
});

/** What a failed test left behind would stand in the way of the next one: the popup's page in a tab, or an open question. */
afterEach(async () => {
  for (const page of world.context.pages()) if (page.url() === POPUP) await page.close();
  const open = await world.worker.evaluate(() => chrome.action.getBadgeText({}));
  if (open !== "") await ((await world.person.surface("popup/popup.html")) ?? (await world.person.openPopup(shop))).click("Don't allow");
  await shop.close();
});

/** A shared tab of its own for each test. */
async function shareShop(): Promise<string> {
  const shared = await world.sharedTab(`${fixtures.baseUrl}/shop.html?${++tabs}`);
  shop = shared.page;
  return shared.ctx;
}

/** The worker's next wait of a minute takes a moment. */
function hurryTheNextMinute(): Promise<void> {
  return world.worker.evaluate(() => {
    const real = self.setTimeout;
    self.setTimeout = ((run: () => void, ms?: number) => {
      if (ms !== 60_000) return real(run, ms);
      self.setTimeout = real;
      return real(run, 300);
    }) as typeof setTimeout;
  });
}

describe("while the person is being asked", () => {
  let ctx: string;
  const pay = (): Promise<CliResult> => world.atc("click", "--role", "button", "--name", "Pay", "--context", ctx);

  /** Nothing tried so far counted as an answer: the question is still open, and only the person's "no" ends it. */
  async function stillAsked(running: Promise<CliResult>): Promise<void> {
    const box = (await world.person.surface("popup/popup.html")) ?? (await world.person.openPopup(shop));
    await box.waitFor("Allow once");
    expect(await done()).toBe("");
    await box.click("Don't allow");
    expect((await running).json).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    expect(await done()).toBe("");
  }

  it("the same page in a tab shows no question, and its answer doesn't count", async () => {
    ctx = await shareShop();
    const running = pay();
    const id = await (await world.person.asked()).evaluate<string>("ATCQuestion.shown.id");
    const copy = await world.context.newPage();
    await copy.goto(POPUP);
    expect(await copy.evaluate(() => chrome.runtime.sendMessage({ type: "atc:question" }))).toBeNull();
    await copy.evaluate((question) => chrome.runtime.sendMessage({ type: "atc:answer", id: question, allow: true }), id);
    expect(await copy.locator("dialog.question").count()).toBe(0);
    await copy.close();
    await stillAsked(running);
  });

  it("a click made by a script doesn't count, not even inside the box", async () => {
    ctx = await shareShop();
    const running = pay();
    const box = await world.person.asked();
    await box.evaluate("new Promise((resolve) => setTimeout(resolve, ATCQuestion.ALLOW_AFTER_MS + 100))");
    expect(await box.evaluate("document.querySelector('.question .allow').disabled")).toBe(false);
    await box.evaluate("document.querySelector('.question .allow').click()");
    await stillAsked(running);
  });

  it("a key that atc presses goes to a page and never to the box", async () => {
    const other = await world.sharedTab(`${fixtures.baseUrl}/pricing.html?keys`);
    ctx = await shareShop();
    const running = pay();
    await world.person.asked();
    for (const key of ["Tab", "Enter", "Space"]) await world.atc("press", key, "--context", other.ctx);
    await other.page.close();
    await stillAsked(running);
  });

  it("nothing sent to atc's own socket answers it", async () => {
    ctx = await shareShop();
    const paths = resolvePaths({ ATC_HOME: world.home });
    const running = pay();
    const id = await (await world.person.asked()).evaluate<string>("ATCQuestion.shown.id");
    for (const method of ["confirm", "approve", "answer", "atc:answer"]) {
      const request = { method, params: { id, allow: true } } as unknown as Request;
      const auth = readToken(paths);
      expect(await exchange(paths.socket, request, { timeoutMs: 5_000, ...(auth && { auth }) })).toMatchObject({ ok: false, error: "INVALID_ARGUMENT" });
    }
    await stillAsked(running);
  });

  it("no answer in time is a no", async () => {
    ctx = await shareShop();
    await hurryTheNextMinute();
    expect((await pay()).json).toMatchObject({ ok: false, error: "NOT_APPROVED", message: expect.stringContaining("nobody answered") });
    expect(await done()).toBe("");
  });

  it("a button can't be given a harmless name first", async () => {
    ctx = await shareShop();
    await shop.evaluate(() => { document.body.insertAdjacentHTML("beforeend", '<input type="button" value="Delete everything">'); });
    const renamed = await world.atc("type", "--role", "button", "--name", "Delete everything", "--value", "Show more", "--context", ctx);
    expect(renamed.json).toMatchObject({ ok: false, error: "ACTION_FAILED", message: expect.stringContaining("doesn't take text") });
    expect(await shop.locator("input").inputValue()).toBe("Delete everything");
  });

  it("a yes counts only for the button on the page they were asked about", async () => {
    ctx = await shareShop();
    const running = world.atc("click", "--role", "button", "--name", "Delete", "--nth", "0", "--context", ctx);
    const box = await world.person.asked();
    await shop.evaluate(() => document.querySelector("tr")?.remove());
    await box.click("Allow once");
    expect((await running).json).toMatchObject({ ok: false, error: "NOT_APPROVED", message: expect.stringContaining("the page changed") });
    expect(await done()).toBe("");
  });
});

describe("a program in atc's place", () => {
  let impostor: Impostor;
  let tab: number;
  const delete_ = { op: "act", action: "click", label: "Delete", target: { kind: "role", role: "button", name: "Delete", nth: 0 } };
  const UNKNOWN = { result: { ok: false, error: "INVALID_ARGUMENT" } };

  beforeAll(async () => {
    impostor = await Impostor.replace(world);
  });

  afterAll(async () => {
    await impostor?.close();
  });

  async function shareWithImpostor(): Promise<void> {
    shop = await world.context.newPage();
    await shop.goto(`${fixtures.baseUrl}/shop.html?${++tabs}`);
    await world.person.share(shop);
    tab = await impostor.tabAt(shop.url());
  }

  it("can't bring the answer along", async () => {
    await shareWithImpostor();
    const claims = { allowed: true, approved: true, confirmed: true };
    expect(await impostor.command(tab, "page", { op: { ...delete_, ...claims } })).toMatchObject(UNKNOWN);
    const running = impostor.command(tab, "page", { op: delete_, ...claims }, claims);
    const box = await world.person.asked();
    const id = await box.evaluate<string>("ATCQuestion.shown.id");
    for (const type of ["atc:answer", "answer", "command"]) impostor.say({ type, id, allow: true, allowed: id });
    expect(await done()).toBe("");
    await box.click("Don't allow");
    expect(await running).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    expect(await done()).toBe("");
  });

  it("can't do anything else in that tab until the person has answered", async () => {
    await shareWithImpostor();
    const running = impostor.command(tab, "page", { op: delete_ });
    const box = await world.person.asked();
    const others: [string, Json][] = [
      ["page", { op: { op: "act", action: "click", label: "sizes", target: { kind: "text", text: "Show sizes" } } }],
      ["page", { op: { op: "press", key: "Tab" } }],
      ["page", { op: delete_ }],
      ["navigate", { url: `${fixtures.baseUrl}/pricing.html` }],
      ["reload", {}],
    ];
    for (const [action, payload] of others) {
      expect(await impostor.command(tab, action, payload), JSON.stringify(payload)).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    }
    await box.click("Allow once");
    expect(await running).toMatchObject({ ok: true });
    expect(await done()).toBe("Delete (Red shirt);");
  });

  it("can't make the box say something else than what will happen", async () => {
    await shareWithImpostor();
    await shop.getByRole("button", { name: "Pay" }).focus();
    const enter = { op: "press", key: "Enter" };
    expect(await impostor.command(tab, "page", { op: { ...enter, action: "type" } })).toMatchObject(UNKNOWN);
    const truths: [Json, string][] = [[{ ...delete_, label: "Show sizes" }, "click “Delete”"], [enter, "press Enter on “Pay”"]];
    for (const [op, truth] of truths) {
      const running = impostor.command(tab, "page", { op });
      const box = await world.person.asked();
      expect(await box.text()).toContain(truth);
      await box.click("Don't allow");
      expect(await running).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    }
    expect(await done()).toBe("");
  });

  it("can't hide where it sends the tab", async () => {
    await shareWithImpostor();
    const bank = `${fixtures.baseUrl.replace("127.0.0.1", "mybank.localhost")}/shop.html`;
    for (const url of [[bank], { href: bank }, [POPUP]]) {
      expect(await impostor.command(tab, "navigate", { url })).toMatchObject({ ok: false });
      expect(shop.url()).toContain("127.0.0.1");
    }
  });

  it("gets a no at once when it is too old to wait for the person", async () => {
    await shareWithImpostor();
    for (const protocol of [undefined, 2]) {
      const answer = await impostor.command(tab, "page", { op: delete_ }, { protocol });
      expect(answer).toMatchObject({ ok: false, error: "NOT_APPROVED", message: expect.stringContaining("npm install -g agentic-tab-context") });
    }
    expect(await done()).toBe("");
  });

  it("can't use a page to ask in atc's name", async () => {
    await shareWithImpostor();
    await shop.evaluate(() => {
      const question = { id: "x", action: "click", why: "form", url: location.href, control: { role: "button", name: "Continue" } };
      Object.defineProperty(globalThis, "__atcAgent", { value: { run: () => ({ question }) }, writable: false });
    });
    expect(await impostor.command(tab, "page", { op: { op: "logs", kind: "console", since: 0 } })).toMatchObject({ ok: false });
    expect(await world.person.surface("popup/popup.html")).toBeNull();
  });
});
