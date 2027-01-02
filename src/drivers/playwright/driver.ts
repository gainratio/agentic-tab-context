/**
 * PlaywrightDriver: a persistent browser window per profile (`atc open`), for
 * chromium, chrome, brave, edge, firefox and webkit. Logins stay in the profile.
 */
import { mkdir, stat } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import type { ElementHandle } from "playwright-core";
import { AtcError } from "../../contracts/errors.js";
import type {
  ActionResult,
  BrowserDriver,
  BrowserSession,
  ConsoleEntry,
  LiveTab,
  NetworkEntry,
  OpenOptions,
  PageState,
  ScreenshotResult,
  Target,
} from "../../contracts/types.js";
import type { DriverOptions } from "../index.js";
import { pageExpression, toPageState } from "../page-agent.js";
import { type Leave, type Step, personAllows, riskRule } from "./approval.js";
import { observePlaywrightAction } from "./observe.js";
import { describeTarget } from "../target.js";
import type { ManagedBrowser } from "./executables.js";
import { ACTION_TIMEOUT_MS, type FailureContext, NAVIGATION_TIMEOUT_MS, guard, navFailure, navigation, selectOption, toAtcError } from "./helpers.js";
import { controlView, findClicked, findTarget } from "./locate.js";
import { claimProfile, releaseProfile } from "./locks.js";
import { validateSinceSeq } from "./logs.js";
import { ManagedTabs } from "./managed-tabs.js";
import { withSecretsCovered } from "./screenshot-mask.js";
import { type SessionState, launchContext, newSession } from "./session.js";

const LOAD = { waitUntil: "load", timeout: NAVIGATION_TIMEOUT_MS } as const;

export class PlaywrightDriver implements BrowserDriver {
  private readonly sessions = new Map<string, SessionState>();
  private readonly keepAliveTimers = new Map<string, ReturnType<typeof setInterval>>();
  private readonly tabs: ManagedTabs;
  constructor(
    readonly name: ManagedBrowser,
    private readonly options: DriverOptions,
  ) { this.tabs = new ManagedTabs(name, this.sessions); }

  async open(options: OpenOptions): Promise<BrowserSession> {
    const { profilesDir, executablePath, launch = launchContext } = this.options;
    let profileDir = "";
    try {
      if (options.profile !== undefined) profileDir = await claimProfile(profilesDir, options.profile);
      const context = await launch(this.name, profileDir, options.headless, executablePath);
      return this.tabs.track(await newSession(context, profileDir, this.name, riskRule(options)));
    } catch (error) {
      releaseProfile(profileDir);
      throw toAtcError(error, { action: "open browser", code: "ACTION_FAILED" });
    }
  }

  async close(session: BrowserSession): Promise<void> {
    this.clearKeepAliveTimer(session.sessionId);
    await this.tabs.close(session.sessionId);
  }

  onDisconnect(session: BrowserSession, callback: () => void): void {
    const state = this.sessions.get(session.sessionId);
    if (state === undefined || state.disconnected) queueMicrotask(callback);
    else state.disconnectCallbacks.push(() => { this.clearKeepAliveTimer(session.sessionId); callback(); });
  }

  async navigate(session: BrowserSession, url: string): Promise<void> {
    const state = this.live(session);
    await this.leave(state, navFailure("navigate", url), () => state.page.goto(url, LOAD), { to: url });
  }

  async back(session: BrowserSession): Promise<void> {
    const state = this.live(session);
    await this.leave(state, navFailure("go back", state.page.url()), () => state.page.goBack(LOAD));
  }

  async forward(session: BrowserSession): Promise<void> {
    const state = this.live(session);
    await this.leave(state, navFailure("go forward", state.page.url()), () => state.page.goForward(LOAD));
  }

  async reload(session: BrowserSession): Promise<void> {
    const state = this.live(session);
    await this.leave(state, navFailure("reload", state.page.url()), () => state.page.reload(LOAD), { sendsForm: state.networkLog.fromForm });
  }

  async location(session: BrowserSession): Promise<{ url: string; title: string }> {
    const state = this.live(session);
    return guard(state, { action: "read location", code: "ACTION_FAILED" }, async () => ({ url: state.page.url(), title: await state.page.title() }));
  }

  async inspect(session: BrowserSession, maxChars = 0): Promise<PageState> {
    const state = this.live(session);
    return guard(state, { action: "inspect", code: "ACTION_FAILED" }, async () => {
      const op = maxChars > 0 ? { op: "inspect" as const, maxChars } : { op: "inspect" as const };
      const result = await state.page.evaluate<string>(pageExpression(op));
      return toPageState(JSON.parse(result) as unknown);
    });
  }

  click(session: BrowserSession, target: Target): Promise<ActionResult> {
    return this.act(session, target, { op: "act", action: "click" }, { action: "click", code: "ACTION_FAILED" }, (element) => element.click({ timeout: ACTION_TIMEOUT_MS }), findClicked);
  }

  type(session: BrowserSession, target: Target, value: string): Promise<ActionResult> {
    const failure: FailureContext = { action: "type", code: "ACTION_FAILED", secret: value };
    return this.act(session, target, { op: "act", action: "type" }, failure, (element) => element.fill(value, { timeout: ACTION_TIMEOUT_MS }));
  }

  select(session: BrowserSession, target: Target, value: string): Promise<ActionResult> {
    const failure: FailureContext = { action: "select", code: "ACTION_FAILED", secret: value };
    return this.act(session, target, { op: "act", action: "select", value }, failure, (element) => selectOption(element, target, value));
  }

  press(session: BrowserSession, key: string): Promise<ActionResult> {
    const state = this.live(session);
    return observePlaywrightAction(state.page, () => guard(state, { action: "press", code: "ACTION_FAILED" }, async () => {
      const approval = await personAllows(state, state.page, { op: "press", key });
      await state.page.keyboard.press(key);
      return { matched: 1, ...approval };
    }));
  }

  upload(session: BrowserSession, target: Target, path: string): Promise<ActionResult> {
    const failure: FailureContext = { action: "upload", code: "ACTION_FAILED", details: { path } };
    return this.act(session, target, { op: "upload", files: [{ name: basename(path) }] }, failure, (element) => element.setInputFiles(path));
  }

  async screenshot(session: BrowserSession, path: string, fullPage: boolean, redact = true): Promise<ScreenshotResult> {
    const state = this.live(session);
    const absolute = resolve(path);
    return guard(state, { action: "screenshot", code: "ACTION_FAILED", details: { path: absolute } }, async () => {
      await mkdir(dirname(absolute), { recursive: true });
      await withSecretsCovered(state.page, redact, () => state.page.screenshot({ path: absolute, fullPage, type: "png" }));
      return { path: absolute, bytes: (await stat(absolute)).size };
    });
  }

  async console(session: BrowserSession, sinceSeq: number): Promise<ConsoleEntry[]> {
    return this.live(session).consoleLog.since(validateSinceSeq(sinceSeq));
  }

  async network(session: BrowserSession, sinceSeq: number): Promise<NetworkEntry[]> {
    return this.live(session).networkLog.since(validateSinceSeq(sinceSeq));
  }

  async listTabs(): Promise<LiveTab[]> {
    return this.tabs.list();
  }

  bindTab(tabId: string): Promise<BrowserSession> {
    return Promise.resolve().then(() => this.tabs.bind(tabId));
  }

  async setKeepAlive(session: BrowserSession, enabled: boolean): Promise<void> {
    const state = this.live(session);
    this.clearKeepAliveTimer(session.sessionId);
    if (!enabled) return;
    await state.page.evaluate<string>(pageExpression({ op: "keepalive" })).catch(() => undefined);
    const timer = setInterval(() => void state.page.evaluate<string>(pageExpression({ op: "keepalive" })).catch(() => undefined), 120_000);
    timer.unref();
    this.keepAliveTimers.set(session.sessionId, timer);
  }

  private clearKeepAliveTimer(sessionId: string): void {
    const timer = this.keepAliveTimers.get(sessionId);
    if (timer !== undefined) clearInterval(timer);
    this.keepAliveTimers.delete(sessionId);
  }

  /** Throws CONTEXT_CLOSED synchronously-in-a-promise for closed or unknown sessions. */
  private live(session: BrowserSession): SessionState {
    const state = this.sessions.get(session.sessionId);
    if (state === undefined || state.closing !== undefined) throw new AtcError("CONTEXT_CLOSED", "This browser context is closed or unknown");
    return state;
  }

  private async leave(state: SessionState, failure: FailureContext, go: () => Promise<unknown>, more: Omit<Leave, "op"> = {}): Promise<void> {
    await navigation(state, state.page, failure, async () => {
      await personAllows(state, state.page, { op: "leave", ...more });
      await go();
    });
  }

  private async act(session: BrowserSession, target: Target, step: Step, failure: FailureContext, perform: (element: ElementHandle<Element>) => Promise<unknown>, find = findTarget): Promise<ActionResult> {
    const state = this.live(session);
    const scoped: FailureContext = { ...failure, action: `${failure.action} ${describeTarget(target)}` };
    return observePlaywrightAction(state.page, () => guard(state, scoped, async () => {
      const element = await find(state.page, target);
      const control = await controlView(element);
      const approval = await personAllows(state, element, step);
      await perform(element); // The very element the person was asked about, also if the page has changed since.
      return { matched: 1, control, ...approval };
    }));
  }
}
