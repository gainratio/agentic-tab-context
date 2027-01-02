import { mkdir, mkdtemp, readFile, rm, stat, symlink } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AtcError, type ErrorCode } from "../../src/contracts/errors.js";
import type { BrowserDriver, BrowserSession, Target } from "../../src/contracts/types.js";
import { createDriver } from "../../src/drivers/index.js";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";
import { startFixtureServer, type FixtureServer } from "../helpers/fixture-server.js";

function chromiumPath(): string | undefined {
  return resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
}

async function expectAtcError(
  promise: Promise<unknown>,
  code: ErrorCode,
  details?: Record<string, unknown>,
): Promise<AtcError> {
  const error = await promise.then(
    () => {
      throw new Error(`expected ${code}, but the call succeeded`);
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AtcError);
  const typed = error as AtcError;
  expect(typed.code).toBe(code);
  if (details !== undefined) expect(typed.details).toEqual(details);
  return typed;
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 5_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value) || Date.now() > deadline) return value;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
  }
}

/** A localhost port with nothing listening on it (connection refused). */
async function closedPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolveListen) => probe.listen(0, "127.0.0.1", resolveListen));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolveClose) => probe.close(() => resolveClose()));
  return port;
}

const save: Target = { kind: "role", role: "button", name: "Save" };
const deleteButton: Target = { kind: "role", role: "button", name: "Delete" };

/** Fixture-only access for creating sibling tabs; assertions use the driver API. */
function ownedContext(driver: BrowserDriver, session: BrowserSession): BrowserContext {
  const states = Reflect.get(driver, "sessions") as Map<string, { context: BrowserContext }>;
  const state = states.get(session.sessionId);
  if (state === undefined) throw new Error("test browser session is missing");
  return state.context;
}

describe("ChromiumDriver (e2e, headless)", () => {
  let server: FixtureServer;
  let workDir: string;
  let driver: BrowserDriver;
  let session: BrowserSession;
  const opened: BrowserSession[] = [];

  /** Without a profile the window starts empty, and then nothing in it waits for a person. */
  async function openSession(profile?: string): Promise<BrowserSession> {
    const result = await driver.open({ headless: true, ...(profile !== undefined && { profile }) });
    opened.push(result);
    return result;
  }

  beforeAll(async () => {
    server = await startFixtureServer();
    workDir = await mkdtemp(join(tmpdir(), "atc-driver-"));
    const executablePath = chromiumPath();
    driver = createDriver("chromium", {
      profilesDir: join(workDir, "profiles"),
      ...(executablePath === undefined ? {} : { executablePath }),
    });
    session = await openSession();
  });

  afterAll(async () => {
    for (const each of opened) await driver.close(each);
    await server.close();
    await rm(workDir, { recursive: true, force: true });
  });

  it("navigates to the fixture and reports location and title", async () => {
    await driver.navigate(session, `${server.baseUrl}/app.html`);
    expect(await driver.location(session)).toEqual({ url: `${server.baseUrl}/app.html`, title: "Fixture App" });
  });

  it("inspect returns an ARIA snapshot containing the Save button", async () => {
    const state = await driver.inspect(session);
    expect(state.url).toBe(`${server.baseUrl}/app.html`);
    expect(state.title).toBe("Fixture App");
    expect(state.aria).toContain('button "Save"');
  });

  it("clicks a uniquely matched button", async () => {
    expect(await driver.click(session, save)).toMatchObject({ matched: 1 });
  });

  it("refuses an ambiguous target and reports the match count", async () => {
    const error = await expectAtcError(driver.click(session, deleteButton), "AMBIGUOUS_TARGET", { matched: 2 });
    expect(error.message).toContain("Delete");
  });

  it("uses nth as the explicit escape hatch", async () => {
    expect(await driver.click(session, { ...deleteButton, nth: 1 })).toMatchObject({ matched: 1 });
  });

  it("rejects an out-of-range nth with TARGET_NOT_FOUND", async () => {
    await expectAtcError(driver.click(session, { ...deleteButton, nth: 5 }), "TARGET_NOT_FOUND", { matched: 2 });
  });

  it("does not count hidden elements", async () => {
    await expectAtcError(
      driver.click(session, { kind: "role", role: "button", name: "Hidden Only" }),
      "TARGET_NOT_FOUND",
      { matched: 0 },
    );
    await expectAtcError(
      driver.click(session, { kind: "selector", selector: "section button" }),
      "AMBIGUOUS_TARGET",
      { matched: 2 },
    );
  });

  it("matches names exactly, not by substring", async () => {
    await expectAtcError(driver.click(session, { kind: "role", role: "button", name: "Sav" }), "TARGET_NOT_FOUND");
  });

  it("types into a labelled field and the page sees the value", async () => {
    const value = "Blue Shirt 42";
    expect(await driver.type(session, { kind: "label", label: "Product Name" }, value)).toMatchObject({ matched: 1 });
    await driver.click(session, save);
    const state = await driver.inspect(session);
    expect(state.aria).toContain(`Saved: ${value}`);
  });

  it("never leaks the typed value in errors", async () => {
    const secret = "hunter2-secret";
    const error = await expectAtcError(
      driver.type(session, { kind: "label", label: "No Such Field" }, secret),
      "TARGET_NOT_FOUND",
    );
    expect(error.message).not.toContain(secret);
    expect(JSON.stringify(error.details)).not.toContain(secret);
  });

  it("selects an option by label, falling back to value", async () => {
    const env: Target = { kind: "label", label: "Environment" };
    expect(await driver.select(session, env, "Stage")).toMatchObject({ matched: 1 });
    expect((await driver.inspect(session)).aria).toMatch(/combobox "Environment"[^\n]*\n(?:[^\n]*\n)*?[^\n]*option "Stage" \[selected\]/);
    expect(await driver.select(session, env, "Prod")).toMatchObject({ matched: 1 });
    await expectAtcError(driver.select(session, env, "Nope"), "TARGET_NOT_FOUND");
  });

  it("captures console logs and errors with increasing seq", async () => {
    await driver.click(session, { kind: "text", text: "Break" });
    const entries = await waitFor(
      () => driver.console(session, 0),
      (list) => list.some((entry) => entry.text === "boom"),
    );
    expect(entries.some((entry) => entry.type === "log" && entry.text.startsWith("saved"))).toBe(true);
    expect(entries.some((entry) => entry.type === "error" && entry.text === "boom")).toBe(true);
    const seqs = entries.map((entry) => entry.seq);
    expect(seqs[0]).toBe(1);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    for (const entry of entries) expect(Number.isNaN(Date.parse(entry.at))).toBe(false);

    const last = seqs.at(-1) ?? 0;
    expect(await driver.console(session, last)).toEqual([]);
    expect((await driver.console(session, last - 1)).map((entry) => entry.seq)).toEqual([last]);
  });

  it("captures uncaught page errors as pageerror", async () => {
    await driver.navigate(session, "data:text/html,<script>throw new Error('kaboom')</script>");
    const entries = await waitFor(
      () => driver.console(session, 0),
      (list) => list.some((entry) => entry.type === "pageerror"),
    );
    expect(entries.find((entry) => entry.type === "pageerror")?.text).toContain("kaboom");
    await driver.navigate(session, `${server.baseUrl}/app.html`);
  });

  it("captures network requests including the 404 for /missing.json", async () => {
    await driver.click(session, { kind: "text", text: "Break" });
    const entries = await waitFor(
      () => driver.network(session, 0),
      (list) => list.some((entry) => entry.url.endsWith("/missing.json") && entry.status === 404),
    );
    const missing = entries.find((entry) => entry.url === `${server.baseUrl}/missing.json` && entry.status !== undefined);
    expect(missing).toMatchObject({ method: "GET", status: 404 });
    const page = entries.find((entry) => entry.url === `${server.baseUrl}/app.html`);
    expect(page).toMatchObject({ method: "GET", status: 200, resourceType: "document" });
    expect(entries[0]?.seq).toBe(1);
  });

  it("records failed requests with a failure reason, and the next navigation still works", async () => {
    const before = (await driver.network(session, 0)).at(-1)?.seq ?? 0;
    const unreachable = `http://127.0.0.1:${await closedPort()}/unreachable`;
    await expectAtcError(driver.navigate(session, unreachable), "NAVIGATION_FAILED", { url: unreachable });
    const entries = await driver.network(session, before);
    const failed = entries.find((entry) => entry.url === unreachable);
    expect(failed?.failure).toBeTruthy();
    expect(failed?.status).toBeUndefined();
    await driver.navigate(session, `${server.baseUrl}/app.html`);
    expect((await driver.location(session)).title).toBe("Fixture App");
  });

  it("writes a non-empty PNG screenshot, creating parent dirs", async () => {
    await driver.navigate(session, `${server.baseUrl}/app.html`);
    const path = join(workDir, "shots", "nested", "app.png");
    const result = await driver.screenshot(session, path, true);
    expect(result.path).toBe(path);
    expect(result.bytes).toBeGreaterThan(0);
    expect((await stat(path)).size).toBe(result.bytes);
  });

  it("masks canvas, video, and cross-origin iframe regions by default", async () => {
    const other = await startFixtureServer();
    try {
      await driver.navigate(session, `${server.baseUrl}/app.html`);
      const page = ownedContext(driver, session).pages()[0]!;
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
      const path = join(workDir, "masked-regions.png");
      await driver.screenshot(session, path, false, true);
      const data = `data:image/png;base64,${(await readFile(path)).toString("base64")}`;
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
      await driver.navigate(session, `${server.baseUrl}/app.html`);
    }
  });

  it("supports back, forward and reload", async () => {
    await driver.navigate(session, `${server.baseUrl}/app.html`);
    await driver.navigate(session, `${server.baseUrl}/pricing.html`);
    expect((await driver.location(session)).title).toBe("Pricing");
    await driver.back(session);
    expect(await driver.location(session)).toEqual({ url: `${server.baseUrl}/app.html`, title: "Fixture App" });
    await driver.forward(session);
    expect((await driver.location(session)).title).toBe("Pricing");
    await driver.reload(session);
    expect(await driver.location(session)).toEqual({ url: `${server.baseUrl}/pricing.html`, title: "Pricing" });
  });

  it("refuses to open a profile that is already in use", async () => {
    const first = await openSession("main");
    const error = await expectAtcError(driver.open({ profile: "main", headless: true }), "ACTION_FAILED");
    expect(error.message).toContain("main");
    await driver.close(first);
  });

  it("refuses a profile whose user-data dir is locked by another live Chromium process", async () => {
    const lockedDir = join(workDir, "profiles", "locked-elsewhere");
    await mkdir(lockedDir, { recursive: true });
    await symlink(`${hostname()}-${process.ppid}`, join(lockedDir, "SingletonLock"));
    await expectAtcError(driver.open({ profile: "locked-elsewhere", headless: true }), "ACTION_FAILED", {
      profile: "locked-elsewhere",
    });
  });

  it("ignores a stale SingletonLock left by a dead process", async () => {
    const staleDir = join(workDir, "profiles", "stale-lock");
    await mkdir(staleDir, { recursive: true });
    await symlink(`${hostname()}-2147483646`, join(staleDir, "SingletonLock"));
    const stale = await openSession("stale-lock");
    await driver.close(stale);
  });

  it("rejects profile names that would escape the profiles dir", async () => {
    await expectAtcError(driver.open({ profile: "../evil", headless: true }), "INVALID_ARGUMENT");
  });

  it("fires onDisconnect exactly once, then reports CONTEXT_CLOSED", async () => {
    const other = await openSession("secondary");
    let fired = 0;
    driver.onDisconnect(other, () => {
      fired += 1;
    });
    await driver.close(other);
    await driver.close(other); // idempotent
    expect(fired).toBe(1);

    await expectAtcError(driver.location(other), "CONTEXT_CLOSED");
    await expectAtcError(driver.navigate(other, `${server.baseUrl}/app.html`), "CONTEXT_CLOSED");
    await expectAtcError(driver.click(other, save), "CONTEXT_CLOSED");
    await expectAtcError(driver.console(other, 0), "CONTEXT_CLOSED");
    await expectAtcError(driver.network(other, 0), "CONTEXT_CLOSED");
  });

  it("frees the profile after close so it can be reopened", async () => {
    const reopened = await openSession("secondary");
    await driver.navigate(reopened, `${server.baseUrl}/pricing.html`);
    expect((await driver.location(reopened)).title).toBe("Pricing");
    await driver.close(reopened);
  });

  it("treats unknown sessions as CONTEXT_CLOSED", async () => {
    await expectAtcError(driver.inspect({ sessionId: "nope" }), "CONTEXT_CLOSED");
  });

  it("keeps managed page bindings immutable when another tab is bound", async () => {
    const original = await openSession("immutable-tabs");
    await driver.navigate(original, `${server.baseUrl}/app.html`);
    const page = await ownedContext(driver, original).newPage();
    await page.goto(`${server.baseUrl}/pricing.html`);
    const listed = await driver.listTabs?.() ?? [];
    const tab = listed.find((item) => item.url === page.url() && item.tabId.includes(original.sessionId));
    expect(tab).toBeDefined();
    const bound = await driver.bindTab!(tab!.tabId);
    opened.push(bound);
    expect(bound.sessionId).not.toBe(original.sessionId);
    expect((await driver.location(original)).title).toBe("Fixture App");
    expect((await driver.location(bound)).title).toBe("Pricing");
    expect(original.tabId).toBe(listed.find((item) => item.url.endsWith("/app.html") && item.tabId.includes(original.sessionId))?.tabId);
    let disconnected = 0;
    driver.onDisconnect!(original, () => disconnected++);
    driver.onDisconnect!(bound, () => disconnected++);
    await ownedContext(driver, original).close();
    expect(disconnected).toBe(2);
    await expectAtcError(driver.location(original), "CONTEXT_CLOSED");
    await expectAtcError(driver.location(bound), "CONTEXT_CLOSED");
  });

  it("redacts managed password values before and after a reveal toggle", async () => {
    const protectedSession = await openSession("password-inspection");
    const page = ownedContext(driver, protectedSession).pages()[0]!;
    await page.setContent('<label>Password<input type="password" value="MANAGED_PREFILLED_SECRET"></label><label>Revealed<input type="text" autocomplete="current-password" value="MANAGED_REVEALED_SECRET"></label>');
    expect((await driver.inspect(protectedSession)).aria).not.toMatch(/MANAGED_PREFILLED_SECRET|MANAGED_REVEALED_SECRET/);
    await page.getByLabel("Password", { exact: true }).fill("MANAGED_EDITED_SECRET");
    expect((await driver.inspect(protectedSession)).aria).not.toContain("MANAGED_EDITED_SECRET");
    await page.getByLabel("Password", { exact: true }).evaluate((element) => { (element as HTMLInputElement).type = "text"; });
    expect((await driver.inspect(protectedSession)).aria).not.toContain("MANAGED_EDITED_SECRET");
  });

  it("inspects and operates controls inside nested open shadow roots", async () => {
    const shadowSession = await openSession("shadow-inspection");
    const page = ownedContext(driver, shadowSession).pages()[0]!;
    await page.setContent('<main><div id="host"></div></main>');
    await page.evaluate(() => {
      const outer = document.querySelector("#host")!.attachShadow({ mode: "open" });
      const nested = document.createElement("div");
      outer.append(nested);
      const inner = nested.attachShadow({ mode: "open" });
      inner.innerHTML = '<button>Shadow Save</button><label for="secret">Shadow Password</label><input id="secret" type="password" value="SHADOW_SECRET">';
      inner.querySelector("button")!.addEventListener("click", () => document.body.setAttribute("data-saved", "true"));
    });
    const inspected = (await driver.inspect(shadowSession)).aria;
    expect(inspected).toContain('button "Shadow Save"');
    expect(inspected).toContain('textbox "Shadow Password" [redacted]');
    expect(inspected).not.toContain("SHADOW_SECRET");
    await driver.click(shadowSession, { kind: "role", role: "button", name: "Shadow Save" });
    expect(await page.getAttribute("body", "data-saved")).toBe("true");
  });

  it("never reuses a managed tab id after an earlier sibling closes", async () => {
    const original = await openSession("stable-tab-ids");
    const context = ownedContext(driver, original);
    const earlier = await context.newPage();
    const target = await context.newPage();
    await target.goto(`${server.baseUrl}/pricing.html`);
    const later = await context.newPage();
    await later.goto(`${server.baseUrl}/app.html`);
    const tabId = (await driver.listTabs!()).find((item) => item.url === target.url() && item.tabId.includes(original.sessionId))!.tabId;
    await earlier.close();
    const bound = await driver.bindTab!(tabId);
    opened.push(bound);
    expect((await driver.location(bound)).title).toBe("Pricing");
    await target.close();
    await expectAtcError(driver.bindTab!(tabId), "TARGET_NOT_FOUND");
    await expectAtcError(driver.location(bound), "CONTEXT_CLOSED");
    expect((await driver.location(original)).url).toBe("about:blank");
  });

  it("keeps sibling managed bindings alive until their last binding closes", async () => {
    const original = await openSession("shared-tab-lifecycle");
    await driver.navigate(original, `${server.baseUrl}/app.html`);
    const sibling = await ownedContext(driver, original).newPage();
    await sibling.goto(`${server.baseUrl}/pricing.html`);
    const tabId = (await driver.listTabs!()).find((item) => item.url === sibling.url() && item.tabId.includes(original.sessionId))!.tabId;
    const bound = await driver.bindTab!(tabId);
    opened.push(bound);
    let disconnected = 0;
    driver.onDisconnect!(bound, () => disconnected++);
    await driver.close(original);
    expect((await driver.location(bound)).title).toBe("Pricing");
    await driver.close(bound);
    expect(disconnected).toBe(1);
    await expectAtcError(driver.location(bound), "CONTEXT_CLOSED");
  });
});

describe("createDriver", () => {
  it("returns a managed driver for every browser it can actually launch", () => {
    for (const name of ["chromium", "chrome", "brave", "edge", "firefox", "webkit"] as const) {
      expect(createDriver(name, { profilesDir: tmpdir() }).name).toBe(name);
    }
  });

  it("refuses safari with guidance instead of silently opening WebKit", () => {
    expect(() => createDriver("safari", { profilesDir: tmpdir() })).toThrowError(/Safari.*discovery only/);
  });

  it("returns the shared extension driver, and refuses when there is none", () => {
    const shared = createDriver("chromium", { profilesDir: tmpdir() });
    expect(createDriver("extension", { profilesDir: tmpdir(), extensionDriver: shared })).toBe(shared);
    expect(() => createDriver("extension", { profilesDir: tmpdir() })).toThrowError(AtcError);
  });

  it("fails with UNSUPPORTED_BROWSER when a branded browser is not installed", async () => {
    const missing = (["brave", "edge"] as const).find((name) => resolveExecutable(name) === undefined);
    if (missing === undefined) return;
    await expectAtcError(createDriver(missing, { profilesDir: await mkdtemp(join(tmpdir(), "atc-miss-")) }).open({ profile: "p", headless: true }), "UNSUPPORTED_BROWSER");
  });
});
