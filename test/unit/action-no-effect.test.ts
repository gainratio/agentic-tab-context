import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolvePaths } from "../../src/contracts/paths.js";
import { ContextRegistry } from "../../src/daemon/registry.js";
import { DaemonService } from "../../src/daemon/service.js";
import { FakeDriver, sequenceRandom } from "../helpers/fake-driver.js";

describe("what an action's answer says (S-22)", () => {
  let home: string;
  let service: DaemonService;
  let driver: FakeDriver;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "atc-effect-"));
    const paths = resolvePaths({ ATC_HOME: home });
    const registry = new ContextRegistry({ statePath: paths.state, random: sequenceRandom([0x0101]) });
    driver = new FakeDriver("chromium");
    service = new DaemonService({ registry, paths, env: {}, driverFactory: () => driver });
  });

  afterEach(() => rmSync(home, { recursive: true, force: true }));

  async function open(): Promise<string> {
    const res = await service.handle({ method: "open", params: { browser: "chromium" } });
    return String(res.context);
  }

  it("returns ACTION_NO_EFFECT instead of success when the action changed nothing observable", async () => {
    const context = await open();
    driver.setActionResult("click", { matched: 1, effect: "no_visible_change" });
    expect(await service.handle({ method: "click", params: { context, target: { kind: "text", text: "Noop" } } }))
      .toMatchObject({ ok: false, error: "ACTION_NO_EFFECT", effect: "no_visible_change" });
    expect(driver.calls.filter((entry) => entry.method === "click")).toHaveLength(1);
  });

  it("names the control that was used, also when the action changed nothing", async () => {
    const context = await open();
    const click = { method: "click", params: { context, target: { kind: "role", role: "button", name: "save draft" } } } as const;
    const control = { role: "button", name: "Save draft changes", row: "Invoice 7" };
    for (const effect of ["dom_changed", "no_visible_change"] as const) {
      driver.setActionResult("click", { matched: 1, effect, control });
      expect(await service.handle(click)).toMatchObject({ ok: effect === "dom_changed", effect, control });
    }
  });

  it("leaves tokens out of that name, as everywhere else", async () => {
    const context = await open();
    driver.setActionResult("click", { matched: 1, effect: "dom_changed", control: { role: "button", name: "Copy ghp_abcdefghijklmnop", row: "Key ghp_abcdefghijklmnop" } });
    expect(await service.handle({ method: "click", params: { context, target: { kind: "text", text: "Copy" } } }))
      .toMatchObject({ ok: true, control: { name: "Copy [redacted-token]", row: "Key [redacted-token]" } });
  });

  it("keeps reporting success for DOM, title, URL, and unknown effects", async () => {
    const context = await open();
    for (const effect of ["dom_changed", "title_changed", "url_changed", "unknown"] as const) {
      driver.setActionResult("click", { matched: 1, effect });
      expect(await service.handle({ method: "click", params: { context, target: { kind: "text", text: "Save" } } }))
        .toMatchObject({ ok: true, effect });
    }
  });
});
