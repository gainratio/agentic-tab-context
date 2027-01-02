import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AtcError } from "../../src/contracts/errors.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import type { Request, Response } from "../../src/contracts/protocol.js";
import { AuditTrail } from "../../src/daemon/audit.js";
import { ContextRegistry } from "../../src/daemon/registry.js";
import { DaemonService } from "../../src/daemon/service.js";
import { FakeDriver, sequenceRandom } from "../helpers/fake-driver.js";

const NOW = new Date("2026-12-23T12:00:00.000Z");

describe("actions the person has to allow", () => {
  let home: string;
  let service: DaemonService;
  let driver: FakeDriver;
  const target = { kind: "role" as const, role: "button", name: "Delete" };

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "atc-approval-"));
    const paths = resolvePaths({ ATC_HOME: home });
    const registry = new ContextRegistry({ statePath: paths.state, random: sequenceRandom([0x0101, 0x0202]) });
    driver = new FakeDriver("chromium");
    service = new DaemonService({ registry, paths, env: {}, now: () => NOW, driverFactory: () => driver });
  });

  afterEach(() => rmSync(home, { recursive: true, force: true }));

  async function open(): Promise<string> {
    const res = await service.handle({ method: "open", params: { browser: "chromium" } });
    if (!res.ok) throw new Error("open failed");
    return String(res.context);
  }

  const audit = () => new AuditTrail(resolvePaths({ ATC_HOME: home }).auditLog, () => NOW).read();

  it("can't be answered from the command line: confirm and deny are gone", async () => {
    await open();
    for (const method of ["confirm", "deny"]) {
      const answer = await service.handle({ method, params: { id: "cfm_12345678" } } as unknown as Request);
      expect(answer).toMatchObject({ ok: false, error: "INVALID_ARGUMENT" });
    }
  });

  it("are reported and recorded as refused when the person says no", async () => {
    const context = await open();
    driver.failNext("click", new AtcError("NOT_APPROVED", "the person said no"));
    expect(await service.handle({ method: "click", params: { context, target } })).toMatchObject({ ok: false, error: "NOT_APPROVED" });
    expect(audit()).toContainEqual(expect.objectContaining({ event: "action", method: "click", outcome: "not_approved" }));
  });

  it("are reported and recorded as allowed when the person says yes", async () => {
    const context = await open();
    driver.setActionResult("click", { matched: 1, approved: true });
    expect(await service.handle({ method: "click", params: { context, target } })).toMatchObject({ ok: true, approved: true });
    expect(audit()).toContainEqual(expect.objectContaining({ event: "action", method: "click", approved: true }));
  });

  it("leave no address in the audit log", async () => {
    const context = await open();
    await service.handle({ method: "goto", params: { context, url: "https://shop.example/orders" } });
    await service.handle({ method: "click", params: { context, target } });
    expect(JSON.stringify(audit())).not.toMatch(/https:|orders/);
  });
});

describe("workspace scoping", () => {
  it("filters bindings and unqualified targeting by workspace", async () => {
    const home = mkdtempSync(join(tmpdir(), "atc-workspace-"));
    try {
      const paths = resolvePaths({ ATC_HOME: home });
      const registry = new ContextRegistry({ statePath: paths.state, random: sequenceRandom([0x0101, 0x0202, 0x0303]) });
      const service = new DaemonService({ registry, paths, env: {}, driverFactory: () => new FakeDriver("chromium") });
      const scoped = (workspace: string, request: Request): Promise<Response> => service.handle(service.route(request, workspace).request);
      const alpha = await scoped("alpha", { method: "open", params: { browser: "chromium" } });
      await scoped("beta", { method: "open", params: { browser: "chromium" } });
      expect(registry.get(String(alpha.context))?.workspaceId).toBe("alpha");
      expect(await scoped("alpha", { method: "inspect", params: {} })).toMatchObject({ ok: true, context: String(alpha.context) });
      expect(await scoped("beta", { method: "inspect", params: { context: String(alpha.context) } })).toMatchObject({ ok: false, error: "CONTEXT_NOT_FOUND" });
      const listed = await scoped("alpha", { method: "bindings", params: {} });
      expect(listed).toMatchObject({ ok: true, bindings: [{ context: alpha.context, workspaceId: "alpha" }] });
      const routed = service.route({ method: "inspect", params: {} }, "alpha");
      expect(routed.request).toMatchObject({ params: { workspace: "alpha", context: alpha.context } });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
