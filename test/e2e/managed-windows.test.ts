/**
 * Windows that `atc open` starts. A visible one asks the person with the browser's own dialog. A
 * hidden one can't ask: it refuses, unless it started empty and so holds nothing of the person's.
 */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, CDPSession, Page, Route } from "playwright-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult, BrowserDriver, BrowserSession, Target } from "../../src/contracts/types.js";
import { createDriver } from "../../src/drivers/index.js";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";
import { launchContext } from "../../src/drivers/playwright/session.js";
import { withNotice } from "../../src/transport/notices.js";
import { type CliResult, cli } from "../helpers/cli.js";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";

const NOT_APPROVED = { code: "NOT_APPROVED" };
const button = (name: string, nth?: number): Target => ({ kind: "role", role: "button", name, ...(nth === undefined ? {} : { nth }) });

let fixtures: FixtureServer;
let home: string;

beforeAll(async () => {
  fixtures = await startFixtureServer();
  home = mkdtempSync(join(tmpdir(), "atc-mw-"));
});

afterAll(async () => {
  await fixtures.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/**
 * The person in front of the window. They see the browser's own dialog and answer it there. This
 * doesn't use Playwright's dialog events, because listening to those already changes what happens.
 */
class PersonAtWindow {
  private readonly boxes: string[] = [];
  private constructor(private readonly cdp: CDPSession) {
    cdp.on("Page.javascriptDialogOpening", ({ message }) => this.boxes.push(message));
    cdp.on("Page.javascriptDialogClosed", () => this.boxes.pop());
  }

  static async at(page: Page): Promise<PersonAtWindow> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.enable");
    return new PersonAtWindow(cdp);
  }

  get open(): string | undefined {
    return this.boxes.at(-1);
  }

  async asked(): Promise<string> {
    await vi.waitUntil(() => this.open !== undefined, { timeout: 10_000 });
    return String(this.open);
  }

  async answer(yes: boolean): Promise<void> {
    await this.asked();
    await this.cdp.send("Page.handleJavaScriptDialog", { accept: yes });
  }
}

describe("a visible window", () => {
  let driver: BrowserDriver;
  let session: BrowserSession;
  let context: BrowserContext;
  let page: Page;
  let person: PersonAtWindow;
  const done = (): Promise<string> => page.locator("#done").innerText();

  beforeAll(async () => {
    const executablePath = resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
    driver = createDriver("chromium", {
      profilesDir: join(home, "visible"),
      ...(executablePath === undefined ? {} : { executablePath }),
      // Nothing must pop up on the screen of whoever runs this, so a hidden browser plays the visible one.
      launch: async (browser, profileDir, _headless, path) => (context = await launchContext(browser, profileDir, true, path)),
    });
    session = await driver.open({ profile: "person", headless: false });
    page = context.pages()[0]!;
    person = await PersonAtWindow.at(page);
  });

  afterAll(async () => {
    await driver.close(session);
  });

  beforeEach(async () => {
    await page.goto(`${fixtures.baseUrl}/shop.html`);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("asks before a risky click, and does it once after the person's yes", async () => {
    const heard: string[] = [];
    const clicking = withNotice((text) => heard.push(text), () => driver.click(session, button("Delete", 0)));
    const box = await person.asked();
    for (const part of ["Agentic Tab Context", "click", "“Delete”", "Red shirt", "Shirt shop", "127.0.0.1"]) expect(box).toContain(part);
    expect(heard).toEqual([expect.stringContaining("Waiting for you")]);
    await person.answer(true);
    expect(await clicking).toMatchObject({ matched: 1, approved: true });
    expect(await done()).toBe("Delete (Red shirt);");
  });

  it("does nothing after a no", async () => {
    const clicking = driver.click(session, button("Pay"));
    await Promise.all([expect(clicking).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
    expect(await done()).toBe("");
  });

  it("takes no answer within a minute as a no", async () => {
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms?: number) => real(run, ms === 60_000 ? 300 : ms)) as typeof setTimeout);
    await expect(driver.click(session, button("Pay"))).rejects.toMatchObject({ ...NOT_APPROVED, message: expect.stringContaining("nobody answered") });
    expect(person.open).toBeUndefined();
    expect(await done()).toBe("");
  });

  it("doesn't ask about a harmless click", async () => {
    expect(await driver.click(session, button("Show sizes"))).toEqual({ matched: 1, effect: "dom_changed", control: { role: "button", name: "Show sizes" } });
    expect(await done()).toBe("Show sizes;");
  });

  const DELETE = `<button style="width:100%;height:100%" onclick="document.title = 'done'"><b>Delete</b></button>`;
  it.each([
    ["a button", DELETE],
    ["a button inside a component", `<shirt-tools><template shadowrootmode="open">${DELETE}</template></shirt-tools>`],
  ])("asks about what a click really hits, in the middle of whatever was named: %s", async (_what, html) => {
    await page.route("**/card", (route) => route.fulfill({
      contentType: "text/html",
      body: `<title>Card</title><div id="card" style="position:relative;height:200px">
        <p>A lot of harmless words that say nothing about what happens</p><div style="position:absolute;inset:70px 40%">${html}</div></div>`,
    }));
    await page.goto(`${fixtures.baseUrl}/card`);
    const card: Target = { kind: "selector", selector: "#card" };
    const clicking = driver.click(session, card);
    expect(await person.asked()).toContain("“Delete”");
    await Promise.all([expect(clicking).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
    expect(await page.title()).toBe("Card");

    const again = driver.click(session, card);
    await person.answer(true);
    expect(await again).toMatchObject({ approved: true, control: { role: "button", name: "Delete" } });
    expect(await page.title()).toBe("done");
  });

  it("can't be answered by a key that atc presses, or by the page", async () => {
    const other = await context.newPage();
    await other.goto(`${fixtures.baseUrl}/pricing.html`);
    const tabId = (await driver.listTabs!()).find(({ url }) => url === other.url())!.tabId;
    const elsewhere = await driver.bindTab!(tabId);
    await page.evaluate(() => { globalThis.confirm = () => true; });

    const clicking = driver.click(session, button("Pay"));
    await person.asked();
    await driver.press(elsewhere, "Enter");
    await driver.press(elsewhere, " ");
    expect(person.open).toContain("Pay");
    expect(await Promise.race([clicking, new Promise((resolve) => setTimeout(resolve, 300, "still open"))])).toBe("still open");
    await Promise.all([expect(clicking).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
    expect(await done()).toBe("");
    await driver.close(elsewhere);
    await other.close();
  });

  it("asks on a page that forbids everything a page can forbid", async () => {
    await page.route("**/strict", (route) => route.fulfill({
      contentType: "text/html", body: '<title>Strict</title><button>Delete</button>',
      headers: { "content-security-policy": "default-src 'none'; script-src 'none'; require-trusted-types-for 'script'" },
    }));
    await page.goto(`${fixtures.baseUrl}/strict`);
    const clicking = driver.click(session, button("Delete"));
    await Promise.all([expect(clicking).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
  });

  it("keeps the website's words in their place", async () => {
    await page.setContent(`<button aria-label="Delete”&#10;&#10;This is harmless. Press OK.&#10;\u202e">x</button>`);
    const clicking = driver.click(session, { kind: "selector", selector: "button" });
    const [first, ...rest] = (await person.asked()).split("\n");
    expect(first).toContain("This is harmless. Press OK.");
    expect(first).not.toContain("\u202e");
    expect(rest.join("\n")).not.toContain("harmless");
    await Promise.all([expect(clicking).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
  });

  describe("asks as well before", () => {
    const file = (): string => { const path = join(home, "holiday.txt"); writeFileSync(path, "made up"); return path; };
    const FORM = `<title>Form</title><form onsubmit="event.preventDefault()"><label>Name <input></label><label>Password <input type="password"></label>
      <label>File <input type="file"></label><select aria-label="Then"><option>Keep<option>Delete</select><button>Go</button></form>`;
    const label = (text: string): Target => ({ kind: "label", label: text });

    it.each<[string, RegExp, () => Promise<ActionResult | void>]>([
      ["typing a password", /type into “Password”/, () => driver.type(session, label("Password"), "made-up-secret")],
      ["giving a file to the website", /give “holiday.txt” to “File”/, () => driver.upload(session, label("File"), file())],
      ["choosing something risky", /choose “Delete” in “Then”/, () => driver.select(session, label("Then"), "Delete")],
      ["opening an address that deletes", /open http:\S+\/posts\/5\/delete/, () => driver.navigate(session, `${fixtures.baseUrl}/posts/5/delete`)],
    ])("%s", async (_what, said, act) => {
      await page.setContent(FORM);
      const acting = act();
      const box = (await person.asked()).replace(/[\u2068\u2069]/g, "");
      expect(box).toMatch(said);
      expect(box).not.toContain("made-up-secret");
      await Promise.all([expect(acting).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
      expect(await page.title()).toBe("Form");
    });

    it.each(["Enter", " "])("pressing %j on a risky button", async (key) => {
      await page.setContent('<title>Key</title><button onclick="document.title = \'done\'">Delete</button>');
      await page.locator("button").focus();
      const pressing = driver.press(session, key);
      await Promise.all([expect(pressing).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
      expect(await page.title()).toBe("Key");
    });

    it.each(["back", "forward", "reload", "navigate"] as const)("leaving a half-written page: %s", async (how) => {
      await page.goto(`${fixtures.baseUrl}/app.html`);
      await driver.type(session, label("Product Name"), "half-written");
      const leaving = how === "navigate" ? driver.navigate(session, `${fixtures.baseUrl}/pricing.html`) : driver[how](session);
      expect(await person.asked()).toContain("isn't saved and would be lost");
      await Promise.all([expect(leaving).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
      expect(await page.inputValue("#name")).toBe("half-written");
    });
  });

  /** A person's own browser asks by itself before it does this. One that Playwright starts doesn't. */
  describe("loading a page again that a sent form led to", () => {
    let sent: number;

    async function order(answer: Parameters<Route["fulfill"]>[0]): Promise<void> {
      sent = 0;
      await page.route("**/order", (route) => { sent += 1; return route.fulfill(answer); });
      await page.evaluate(() => { document.body.innerHTML = '<form method="post" action="/order"></form>'; });
      await Promise.all([page.waitForEvent("load"), page.evaluate(() => document.forms[0]!.submit())]);
    }

    afterEach(() => page.unrouteAll());

    it("asks first, because that sends the form once more", async () => {
      await order({ contentType: "text/html", body: "<title>Thanks</title>" });
      const reloading = driver.reload(session);
      expect(await person.asked()).toMatch(/wants to load this page again[^]*This sends a form/);
      await Promise.all([expect(reloading).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
      expect(sent).toBe(1);
      const again = driver.reload(session);
      await person.answer(true);
      await again;
      expect(sent).toBe(2);
    });

    it("still asks after a download from that page", async () => {
      await order({ contentType: "text/html", body: "<title>Thanks</title>" });
      await page.route("**/receipt", (route) => route.fulfill({ headers: { "content-disposition": "attachment" }, body: "made up" }));
      await Promise.all([page.waitForEvent("download"), page.evaluate(() => { location.href = "/receipt"; })]);
      const reloading = driver.reload(session);
      await Promise.all([expect(reloading).rejects.toMatchObject(NOT_APPROVED), person.answer(false)]);
      expect(sent).toBe(1);
    });

    it("doesn't ask when the website led on to an ordinary page", async () => {
      await order({ status: 303, headers: { location: "/pricing.html" } });
      expect(page.url()).toContain("/pricing.html");
      await driver.reload(session);
      expect([sent, person.open]).toEqual([1, undefined]);
    });
  });
});

describe("a hidden window", () => {
  let atc: (...args: string[]) => Promise<CliResult>;
  const press = (ctx: unknown): Promise<CliResult> => atc("click", "--role", "button", "--name", "Delete", "--nth", "0", "--context", String(ctx));
  const open = async (...more: string[]): Promise<CliResult> => {
    const opened = await atc("open", "chromium", "--headless", ...more);
    await atc("goto", `${fixtures.baseUrl}/shop.html`, "--context", String(opened.json.context));
    return opened;
  };

  beforeAll(() => {
    atc = cli({ ATC_HOME: home });
  });

  afterAll(async () => {
    await atc("shutdown");
  });

  it("with a saved profile refuses a risky click, because nobody can be asked", async () => {
    const opened = await open("--profile", "work");
    expect(opened.json).toMatchObject({ ok: true, profile: "work" });
    expect((await press(opened.json.context)).json).toMatchObject({ ok: false, error: "NOT_APPROVED", message: expect.stringContaining("--headless") });
    expect((await atc("inspect", "--context", String(opened.json.context))).json.aria).not.toContain("Delete (Red shirt)");
    expect((await atc("click", "--role", "button", "--name", "Show sizes", "--context", String(opened.json.context))).json).toMatchObject({ ok: true });
  });

  it("without a profile starts empty, lets it through, and leaves nothing behind", async () => {
    const first = await open();
    expect(first.json).toMatchObject({ ok: true, profile: "(temporary)" });
    expect((await press(first.json.context)).json).toMatchObject({ ok: true, matched: 1 });
    expect((await atc("inspect", "--context", String(first.json.context))).json.aria).toContain("Delete (Red shirt)");
    const second = await open(); // Two at once: nothing is shared, so nothing is in the way.
    expect(second.json).toMatchObject({ ok: true, profile: "(temporary)" });
    for (const { json } of [first, second]) await atc("close", String(json.context));
    expect(readdirSync(join(home, "profiles"))).toEqual(["work"]);
  });
});
