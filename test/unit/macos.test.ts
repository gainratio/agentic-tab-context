/**
 * Browsers on a Mac without the extension: atc can list their tabs and nothing more, because there
 * is no way for the person to say which tab it may use.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolvePaths } from "../../src/contracts/paths.js";
import type { LiveTab } from "../../src/contracts/types.js";
import { doctorReport } from "../../src/daemon/doctor.js";
import { ContextRegistry } from "../../src/daemon/registry.js";
import { DaemonService } from "../../src/daemon/service.js";
import { createDriver } from "../../src/drivers/index.js";
import { listMacosTabs } from "../../src/drivers/macos-tabs.js";
import { FakeDriver } from "../helpers/fake-driver.js";

const EDGE_TAB: LiveTab = { tabId: "macos:edge:1234", browser: "edge", source: "macos", url: "https://shirts.example/orders", title: "Orders", active: true };
const SAFARI_TAB: LiveTab = { tabId: "macos:safari:1:2", browser: "safari", source: "macos", url: "https://example.com/a", title: "A", active: false };

const homes: string[] = [];
afterEach(() => { for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true }); });

function serviceWith(tabs: LiveTab[]): DaemonService {
  const home = mkdtempSync(join(tmpdir(), "atc-mac-"));
  homes.push(home);
  const paths = resolvePaths({ ATC_HOME: home });
  const registry = new ContextRegistry({ statePath: paths.state, env: {} });
  return new DaemonService({ registry, paths, env: {}, macosTabs: async () => tabs, driverFactory: (browser) => new FakeDriver(browser) });
}

describe("tabs of a Mac browser without the extension", () => {
  it("are listed", async () => {
    expect(await listMacosTabs(async () => JSON.stringify([EDGE_TAB, SAFARI_TAB]))).toEqual([EDGE_TAB, SAFARI_TAB]);
    expect(await serviceWith([EDGE_TAB]).handle({ method: "tabs", params: {} })).toMatchObject({ ok: true, tabs: [EDGE_TAB] });
  });

  it("are an empty list when macOS doesn't answer", async () => {
    expect(await listMacosTabs(async () => { throw new Error("osascript failed"); })).toEqual([]);
  });

  it("can't be read or used: the answer says what stopped, why, and how to add the extension", async () => {
    const answer = await serviceWith([EDGE_TAB]).handle({ method: "bind", params: { tab: EDGE_TAB.tabId } });
    expect(answer).toMatchObject({ ok: false, error: "UNSUPPORTED_ACTION" });
    for (const part of [/only list/, /share/, /atc setup/, /chrome:\/\/extensions|extension/]) expect(answer.ok === false && answer.message).toMatch(part);
  });

  it("in Safari point to a browser that has the extension", async () => {
    const answer = await serviceWith([SAFARI_TAB]).handle({ method: "bind", params: { tab: SAFARI_TAB.tabId } });
    expect(answer).toMatchObject({ ok: false, error: "UNSUPPORTED_ACTION", message: expect.stringMatching(/Safari.*Chrome/s) });
  });
});

describe("guidance", () => {
  it("refuses a managed Safari window", () => {
    expect(() => createDriver("safari", { profilesDir: "/unused" })).toThrowError(/Safari.*discovery only/);
    expect(() => createDriver("safari", { profilesDir: "/unused" })).not.toThrowError(/atc bind --browser safari/);
  });

  it("doctor says that without the extension a Mac browser can only be listed", () => {
    const report = doctorReport({
      paths: resolvePaths({ ATC_HOME: "/tmp/atc-doctor-guidance-unit" }), env: {},
      tabs: [SAFARI_TAB], openContexts: 0, current: null, platform: "darwin",
    });
    expect(report.nextSteps).toContainEqual(expect.stringMatching(/without the extension.*only list/i));
    expect(JSON.stringify(report.nextSteps)).not.toContain("Apple Events");
  });
});
