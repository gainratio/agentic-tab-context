/**
 * `atc tabs` / `atc bind`: deterministic tab selection, binding through the
 * daemon, reuse of an already-bound tab, and the doctor report.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AtcError } from "../../src/contracts/errors.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import type { BindOptions, BrowserSession, LiveTab } from "../../src/contracts/types.js";
import { ContextRegistry } from "../../src/daemon/registry.js";
import { DaemonService } from "../../src/daemon/service.js";
import { filterTabs, selectTabToBind } from "../../src/daemon/tabs.js";
import { FakeDriver, sequenceRandom } from "../helpers/fake-driver.js";

const AML = "ext:chrome-0a1b2c3d:102";
const AML_TAB: LiveTab = { tabId: AML, browser: "chrome", source: "extension", url: "http://localhost:5182/screen", title: "AML-Filter", active: false };
const TABS: readonly LiveTab[] = [
  { tabId: "ext:chrome-0a1b2c3d:101", browser: "chrome", source: "extension", url: "http://localhost:5181/", title: "EdgeReco", active: true },
  { tabId: "macos:safari:1:1", browser: "safari", source: "macos", url: "http://localhost:5182/screen", title: "AML-Filter", active: true },
  { tabId: "macos:safari:1:2", browser: "safari", source: "macos", url: "http://localhost:5183/", title: "AlmaMesh", active: false },
];

/** A live-tab driver: lists fixed tabs and binds by id. */
class FakeLiveDriver extends FakeDriver {
  readonly bound: string[] = [];
  constructor(private readonly tabs: readonly LiveTab[]) {
    super("chrome");
  }
  listTabs(): Promise<LiveTab[]> {
    return Promise.resolve([...this.tabs]);
  }
  async bindTab(tabId: string): Promise<BrowserSession> {
    this.bound.push(tabId);
    return this.open({ profile: "live", headless: false });
  }
}

describe("filterTabs & selectTabToBind", () => {
  it("filters by query, url, title, browser, active, and tab id", () => {
    expect(filterTabs(TABS, { query: "aml-filter" })).toHaveLength(1);
    expect(filterTabs(TABS, { browser: "safari" })).toHaveLength(2);
    expect(filterTabs(TABS, { browser: "safari", active: true })).toHaveLength(1);
    expect(filterTabs(TABS, { url: "5183" })).toHaveLength(1);
    expect(filterTabs(TABS, { title: "EdgeReco" })).toHaveLength(1);
    expect(filterTabs(TABS, { tab: "macos:safari:1:2" })).toHaveLength(1);
  });

  const refusal = (tabs: readonly LiveTab[], filter: BindOptions): AtcError => {
    try {
      throw new Error(`picked ${selectTabToBind(tabs, filter).title}`);
    } catch (error) {
      return error as AtcError;
    }
  };

  it("picks the only match, else the only one that is called exactly that", () => {
    expect(selectTabToBind(TABS, { query: "AlmaMesh" }).tabId).toBe("macos:safari:1:2");
    expect(selectTabToBind(TABS, { query: "http://localhost:5183/" }).tabId).toBe("macos:safari:1:2");
  });

  it("picks the tab in front when nothing else says which one is meant", () => {
    expect(selectTabToBind(TABS, {}).tabId).toBe("ext:chrome-0a1b2c3d:101");
    expect(selectTabToBind(TABS, { query: "localhost", browser: "chrome", active: true }).tabId).toBe("ext:chrome-0a1b2c3d:101");
  });

  it("never guesses: no match is TARGET_NOT_FOUND, several return the candidates, also when one is in front", () => {
    expect(refusal(TABS, { query: "nope" })).toMatchObject({ code: "TARGET_NOT_FOUND", details: { matched: 0 } });
    for (const filter of [{ query: "localhost" }, { url: "localhost" }]) {
      expect(refusal(TABS, filter)).toMatchObject({ code: "AMBIGUOUS_TARGET", details: { matched: 3, candidates: [...TABS] } });
    }
    expect(refusal(TABS.map((tab) => ({ ...tab, active: false })), {})).toMatchObject({ code: "AMBIGUOUS_TARGET" });
  });
});

describe("binding a shared tab through the daemon", () => {
  let home: string;
  let service: DaemonService;
  let live: FakeLiveDriver;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "atc-bind-"));
    const paths = resolvePaths({ ATC_HOME: home });
    live = new FakeLiveDriver([AML_TAB]);
    const registry = new ContextRegistry({ statePath: paths.state, random: sequenceRandom([0x0010, 0x0020]) });
    const macosTabs = (): Promise<LiveTab[]> => Promise.resolve(TABS.filter((t) => t.source === "macos"));
    service = new DaemonService({ registry, paths, env: {}, extensionDriver: live, macosTabs, driverFactory: (b) => new FakeDriver(b) });
  });

  afterEach(() => rmSync(home, { recursive: true, force: true }));

  it("finds it without retargeting, and drives it when --use is explicit", async () => {
    await service.shareFromExtension(AML);
    expect(await service.handle({ method: "bind", params: { title: "aml-filter", browser: "chrome" } })).toMatchObject({
      ok: true,
      context: "ctx_0010",
      tabId: AML,
      source: "extension",
      current: false,
      reused: true,
    });
    expect(await service.handle({ method: "bind", params: { tab: AML, use: true } })).toMatchObject({
      context: "ctx_0010",
      current: true,
    });
    expect(live.bound).toEqual([AML]);
    expect(await service.handle({ method: "inspect", params: {} })).toMatchObject({ ok: true, context: "ctx_0010" });
  });

  it("says to name it in every command, but only while there are others", async () => {
    await service.shareFromExtension(AML);
    const bind = { method: "bind", params: { tab: AML } } as const;
    expect(await service.handle(bind)).not.toHaveProperty("next");
    await service.handle({ method: "open", params: { browser: "chromium" } });
    expect(await service.handle(bind)).toMatchObject({ ok: true, next: expect.stringContaining("--context ctx_0010") });
  });

  it("refuses `open extension` when two browsers each have a tab in front", async () => {
    const extension = new FakeLiveDriver([{ ...AML_TAB, active: true }, { ...AML_TAB, tabId: "ext:edge-0e0e0e0e:7", browser: "edge", active: true }]);
    const paths = resolvePaths({ ATC_HOME: home });
    service = new DaemonService({ registry: new ContextRegistry({ statePath: paths.state }), paths, env: {}, extensionDriver: extension, driverFactory: (b) => new FakeDriver(b) });
    for (const { tabId } of await extension.listTabs()) await service.shareFromExtension(tabId);
    expect(await service.handle({ method: "open", params: { browser: "extension" } })).toMatchObject({ ok: false, error: "AMBIGUOUS_TARGET", matched: 2 });
  });

  it("does not identify an extension tab by an unrelated managed context's URL", async () => {
    const paths = resolvePaths({ ATC_HOME: home });
    const registry = new ContextRegistry({ statePath: paths.state, random: sequenceRandom([0x0010, 0x0020]) });
    const managed = new FakeDriver("chrome");
    const extension = new FakeLiveDriver(TABS.filter((tab) => tab.source === "extension"));
    const tab = TABS[0];
    if (tab === undefined) throw new Error("extension fixture is missing");
    service = new DaemonService({ registry, paths, env: {}, extensionDriver: extension, driverFactory: () => managed });
    const opened = await service.handle({ method: "open", params: { browser: "chrome" } });
    await service.handle({ method: "goto", params: { url: tab.url } });
    const shared = await service.shareFromExtension(tab.tabId);
    expect(shared).not.toBe(opened.ok && opened.context);
    expect(await service.handle({ method: "bind", params: { tab: tab.tabId } })).toMatchObject({ context: shared, source: "extension" });
    await service.handle({ method: "click", params: { context: shared, target: { kind: "text", text: "Submit" } } });
    expect(extension.bound).toEqual([tab.tabId]);
    expect(managed.calls.filter((call) => call.method === "click")).toHaveLength(0);
    expect(extension.calls.filter((call) => call.method === "click")).toHaveLength(1);
  });

  it("persists the stable managed tab identity and reuses its original open context", async () => {
    const paths = resolvePaths({ ATC_HOME: home });
    const registry = new ContextRegistry({ statePath: paths.state, random: sequenceRandom([0x0010, 0x0020]) });
    const tabId = "managed:chrome:owner:1";
    class ManagedDriver extends FakeDriver {
      readonly bound: string[] = [];
      override async open(options: Parameters<FakeDriver["open"]>[0]): Promise<BrowserSession> {
        return { ...await super.open(options), tabId };
      }
      listTabs(): Promise<LiveTab[]> {
        return Promise.resolve([{ tabId, browser: "chrome", source: "managed", url: "about:blank", title: "", active: true }]);
      }
      bindTab(id: string): Promise<BrowserSession> {
        this.bound.push(id);
        return Promise.resolve({ sessionId: this.sessionIds()[0] ?? "", tabId });
      }
    }
    const managed = new ManagedDriver("chrome");
    service = new DaemonService({ registry, paths, env: {}, driverFactory: () => managed });
    const opened = await service.handle({ method: "open", params: { browser: "chrome" } });
    if (!opened.ok) throw new Error(opened.message);
    expect(registry.get(String(opened.context))).toMatchObject({ source: "managed", tabId });
    expect(await service.handle({ method: "bind", params: { tab: tabId } })).toMatchObject({ context: opened.context, reused: true });
    expect(managed.bound).toHaveLength(0);
  });

  it("makes one context when the same tab is shared twice at once", async () => {
    let release = (): void => undefined;
    let started = (): void => undefined;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const entered = new Promise<void>((resolve) => { started = resolve; });
    const originalBind = live.bindTab.bind(live);
    let entries = 0;
    live.bindTab = async (tabId) => {
      entries += 1;
      started();
      await pending;
      return originalBind(tabId);
    };
    const first = service.shareFromExtension(AML);
    await entered;
    const second = service.shareFromExtension(AML);
    await new Promise<void>((resolve) => setImmediate(resolve));
    const beforeRelease = entries;
    release();
    expect(beforeRelease).toBe(1);
    expect(await first).toBe(await second);
    expect(live.bound).toEqual([AML]);
  });

  it("marks the context closed when the live tab goes away", async () => {
    await service.shareFromExtension(AML);
    live.disconnect(live.sessionIds()[0] ?? "");
    expect(await service.handle({ method: "inspect", params: {} })).toMatchObject({ ok: false, error: "NO_CURRENT_CONTEXT" });
  });

  it("doctor reports what is reachable and what to do next", async () => {
    const report = await service.handle({ method: "doctor", params: {} });
    expect(report).toMatchObject({ ok: true, liveTabs: { extension: 1, macos: 2, managed: 0 } });
    expect(String((report as unknown as { nextSteps: string[] }).nextSteps[0])).toMatch(/atc setup/);
  });
});
