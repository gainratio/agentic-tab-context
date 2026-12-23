import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolvePaths } from "../../src/contracts/paths.js";
import type { Request, Response } from "../../src/contracts/protocol.js";
import { AuditTrail } from "../../src/daemon/audit.js";
import { ConfirmationStore } from "../../src/daemon/confirmations.js";
import { ContextRegistry } from "../../src/daemon/registry.js";
import { DaemonService } from "../../src/daemon/service.js";
import { FakeDriver, sequenceRandom } from "../helpers/fake-driver.js";

const NOW = new Date("2026-12-23T12:00:00.000Z");

describe("ConfirmationStore", () => {
  it("creates single-use, expiring pending requests", () => {
    let now = NOW;
    const store = new ConfirmationStore({ now: () => now, ttlMs: 1000 });
    const pending = store.create({ method: "click", params: { a: 1 }, context: "ctx_0001", workspaceId: "w", summary: "delete" });
    expect(pending.id).toMatch(/^cfm_[0-9a-f]{8}$/);
    expect(store.take(pending.id)).toMatchObject({ method: "click", summary: "delete" });
    expect(store.take(pending.id)).toBeUndefined();
    const expired = store.create({ method: "click", params: {}, context: "ctx_0001", workspaceId: "w", summary: "delete" });
    now = new Date(NOW.getTime() + 5000);
    expect(store.take(expired.id)).toBeUndefined();
  });

  it("supports explicit denial", () => {
    const store = new ConfirmationStore({ now: () => NOW });
    const pending = store.create({ method: "click", params: {}, context: "ctx_0001", workspaceId: "w", summary: "delete" });
    expect(store.deny(pending.id)).toBe(true);
    expect(store.deny(pending.id)).toBe(false);
  });
});

describe("destructive action confirmation", () => {
  let home: string;
  let service: DaemonService;
  let registry: ContextRegistry;
  let driver: FakeDriver;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "atc-confirm-"));
    const paths = resolvePaths({ ATC_HOME: home });
    registry = new ContextRegistry({ statePath: paths.state, random: sequenceRandom([0x0101, 0x0202]) });
    driver = new FakeDriver("chromium");
    service = new DaemonService({ registry, paths, env: {}, now: () => NOW, driverFactory: () => driver });
  });

  afterEach(() => rmSync(home, { recursive: true, force: true }));

  function call(request: Request): Promise<Response> {
    return service.handle(request);
  }

  async function open(): Promise<string> {
    const res = await call({ method: "open", params: { browser: "chromium" } });
    if (!res.ok) throw new Error("open failed");
    return String(res.context);
  }

  it("holds a destructive click until confirm, then executes it exactly once", async () => {
    const context = await open();
    driver.setActionRisk("click", { risk: "commit", summary: 'click destructive control "Delete"' });
    const target = { kind: "role" as const, role: "button", name: "Delete" };
    const first = await call({ method: "click", params: { context, target } });
    expect(first).toMatchObject({ ok: false, error: "CONFIRMATION_REQUIRED", method: "click" });
    expect(driver.calls.filter((entry) => entry.method === "click")).toHaveLength(0);
    const id = String(first.confirmation);
    expect(await call({ method: "confirm", params: { id } })).toMatchObject({ ok: true, matched: 1 });
    expect(driver.calls.filter((entry) => entry.method === "click")).toHaveLength(1);
    expect(await call({ method: "confirm", params: { id } })).toMatchObject({ ok: false, error: "INVALID_ARGUMENT" });
  });

  it("does not accept a client-supplied confirmed flag as approval", async () => {
    const context = await open();
    driver.setActionRisk("click", { risk: "commit", summary: "delete" });
    const res = await call({ method: "click", params: { context, confirmed: true, target: { kind: "text", text: "Delete" } } } as unknown as Request);
    expect(res).toMatchObject({ ok: false, error: "CONFIRMATION_REQUIRED" });
    expect(driver.calls.filter((entry) => entry.method === "click")).toHaveLength(0);
  });

  it("denies a pending action without executing it", async () => {
    const context = await open();
    driver.setActionRisk("click", { risk: "commit", summary: "delete" });
    const first = await call({ method: "click", params: { context, target: { kind: "text", text: "Delete" } } });
    const id = String(first.confirmation);
    expect(await call({ method: "deny", params: { id } })).toMatchObject({ ok: true, denied: true });
    expect(await call({ method: "confirm", params: { id } })).toMatchObject({ ok: false, error: "INVALID_ARGUMENT" });
    expect(driver.calls.filter((entry) => entry.method === "click")).toHaveLength(0);
  });

  it("requires confirmation before navigating with unsaved form data, but not otherwise", async () => {
    const context = await open();
    expect(await call({ method: "goto", params: { context, url: "https://example.com/a" } })).toMatchObject({ ok: true });
    driver.setActionRisk("navigate", { risk: "commit", summary: "navigate away from 1 unsaved form field(s)" });
    const blocked = await call({ method: "goto", params: { context, url: "https://example.com/b" } });
    expect(blocked).toMatchObject({ ok: false, error: "CONFIRMATION_REQUIRED" });
    expect(await call({ method: "confirm", params: { id: String(blocked.confirmation) } })).toMatchObject({ ok: true, url: "https://example.com/b" });
  });

  it("writes confirm/deny and shared-tab audit events without page content", async () => {
    const context = await open();
    driver.setActionRisk("click", { risk: "commit", summary: "delete" });
    const first = await call({ method: "click", params: { context, target: { kind: "text", text: "Delete" } } });
    await call({ method: "confirm", params: { id: String(first.confirmation) } });
    const entries = new AuditTrail(resolvePaths({ ATC_HOME: home }).auditLog, () => NOW).read();
    expect(entries.some((entry) => entry.event === "open" && entry.workspaceId === "default")).toBe(true);
    expect(entries.some((entry) => entry.event === "confirm" && entry.confirmation === first.confirmation)).toBe(true);
    expect(JSON.stringify(entries)).not.toContain("https://");
    expect(await call({ method: "audit", params: { limit: 10 } })).toMatchObject({ ok: true, entries: expect.any(Array) });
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
