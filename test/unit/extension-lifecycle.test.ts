import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

function source(name: string): string {
  return readFileSync(join(import.meta.dirname, "../../extension", name), "utf8")
    .replace(/^import .*;\n/gm, "").replace(/export /g, "");
}

function workerHarness() {
  const data: Record<string, unknown> = {};
  const capturing = new Set<number>();
  const results: Record<string, unknown>[] = [];
  let unwatchGate = Promise.resolve();
  let handler!: (message: Record<string, unknown>) => Promise<void>;
  const listeners = new Map<string, (value?: unknown) => void>();
  let pushes = 0;
  const event = (name: string) => ({ addListener: (fn: (value?: unknown) => void) => listeners.set(name, fn) });
  const context = vm.createContext({
    URL,
    chrome: {
      storage: { session: { get: async () => ({ ...data }), set: async (value: Record<string, unknown>) => Object.assign(data, value) } },
      alarms: { create: async () => undefined, clear: async () => undefined, onAlarm: event("onAlarm") },
      permissions: { getAll: async () => ({ origins: [], permissions: [] }), remove: async () => true },
      runtime: { onInstalled: event("onInstalled"), onStartup: event("onStartup"), onMessage: event("onMessage") },
      tabs: { get: async (id: number) => ({ id, url: "https://example.com/" }), update: async () => undefined, onUpdated: event("onUpdated"), onCreated: event("onCreated"), onRemoved: event("onRemoved"), onMoved: event("onMoved"), onReplaced: event("onReplaced"), onActivated: event("onActivated") },
      windows: { onFocusChanged: event("onFocusChanged") },
      scripting: { executeScript: async (script: { args?: { op: string }[]; target: { tabId: number } }) => {
        const operation = script.args?.[0]?.op;
        if (operation === "watch") capturing.add(script.target.tabId);
        if (operation === "unwatch") { await unwatchGate; capturing.delete(script.target.tabId); }
        return [{ result: { ok: true } }];
      } },
    },
    setMessageHandler: (fn: typeof handler) => { handler = fn; },
    connect: async () => undefined, isConnected: () => true, pushTabs: async () => { pushes += 1; },
    send: (message: Record<string, unknown>) => results.push(message),
  });
  for (const file of ["sidepanel/state.js", "sw/refusal.js", "sw/shared.js", "sw/page-files.js", "sw/page.js", "sw/pages.js", "sw/keepalive.js", "sw/permissions.js", "sw/tab-events.js"]) {
    vm.runInContext(source(file), context);
  }
  vm.runInContext(`globalThis.runCommand = (message) => runPageOp(message.tabId, {op:"watch"});`, context);
  vm.runInContext(source("sw/lifecycle.js"), context);
  vm.runInContext(`${source("service-worker.js")}\nglobalThis.reinject = reinjectWatch; globalThis.shareTab = (id) => share(id, "", async () => ({ ok: true }));`, context);
  return { message: (message: Record<string, unknown>) => handler(message), data, capturing, results,
    share: context.shareTab as (id: number) => Promise<unknown>,
    fire: (name: string, ...args: unknown[]) => listeners.get(name)?.(...args),
    pushes: () => pushes,
    reinject: context.reinject as (id: number, change: { status: string }) => Promise<void>,
    blockUnwatch: (gate: Promise<void>) => { unwatchGate = gate; } };
}

function nativeHarness() {
  const messages: Record<string, unknown>[] = [];
  const data: Record<string, unknown> = {};
  let disconnect!: () => void;
  const context = vm.createContext({
    browserName: () => "chromium", instanceId: async () => "fixture",
    chrome: {
      runtime: { lastError: { message: "native host exited" }, connectNative: () => ({
        onMessage: { addListener() {} }, onDisconnect: { addListener: (fn: typeof disconnect) => { disconnect = fn; } }, postMessage() {},
      }) },
      storage: { session: { set: async (values: Record<string, unknown>) => Object.assign(data, values) } },
    },
  });
  vm.runInContext(`${source("sw/native.js")}\nglobalThis.api = {connect, setMessageHandler};`, context);
  const api = context.api as { connect: () => Promise<void>; setMessageHandler: (fn: (message: Record<string, unknown>) => void) => void };
  api.setMessageHandler((message) => { messages.push(message); });
  return { api, disconnect: () => disconnect(), messages, data };
}

describe("sharing and capture after connection loss", () => {
  it("notifies the worker when the native port disconnects and preserves host errors", async () => {
    const h = nativeHarness();
    await h.api.connect();
    h.disconnect();
    await Promise.resolve();
    expect(h.data.atcHost).toBe("missing: native host exited");
    expect(h.messages).toEqual([{ type: "daemon", connected: false }]);
  });

  it("ends sharing and capture when the daemon disconnects", async () => {
    const h = workerHarness();
    await h.message({ type: "daemon", connected: true });
    await h.share(7);
    await h.message({ type: "command", id: 1, tabId: 7, action: "watch" });
    expect([...h.capturing]).toEqual([7]);
    await h.message({ type: "daemon", connected: false });
    expect(h.data.atcShared).toEqual([]);
    expect([...h.capturing]).toEqual([]);
    await h.reinject(7, { status: "loading" });
    expect([...h.capturing]).toEqual([]);
  });

  it("starts every connection with nothing shared, even if the worker was restarted in between", async () => {
    const h = workerHarness();
    h.data.atcShared = [[7, ""]]; // Left over: a restarted worker never hears that the old connection ended.
    await h.message({ type: "daemon", connected: true });
    expect(h.data.atcShared).toEqual([]);
  });

  it("rejects stale watch commands while disconnected and accepts a fresh share after reconnect", async () => {
    const h = workerHarness();
    await h.message({ type: "daemon", connected: false });
    await h.message({ type: "command", id: 2, tabId: 7, action: "watch" });
    expect([...h.capturing]).toEqual([]);
    expect(h.results).toContainEqual(expect.objectContaining({ id: 2, ok: false }));
    await h.message({ type: "daemon", connected: true });
    await h.share(7);
    await h.message({ type: "command", id: 3, tabId: 7, action: "watch" });
    expect([...h.capturing]).toEqual([7]);
  });

  it("rejects a command admitted before a disconnect even after a fast reconnect", async () => {
    const h = workerHarness();
    await h.message({ type: "daemon", connected: true });
    await h.share(7);
    const stale = h.message({ type: "command", id: 4, tabId: 7, action: "watch" });
    const lost = h.message({ type: "daemon", connected: false });
    const reconnected = h.message({ type: "daemon", connected: true });
    await Promise.all([stale, lost, reconnected]);
    expect([...h.capturing]).toEqual([]);
    expect(h.results).toContainEqual(expect.objectContaining({ id: 4, ok: false }));
  });

  it("finishes capture cleanup before commands from a reconnected daemon run", async () => {
    const h = workerHarness();
    await h.message({ type: "daemon", connected: true });
    await h.share(7);
    await h.message({ type: "command", id: 5, tabId: 7, action: "watch" });
    let release!: () => void;
    h.blockUnwatch(new Promise((resolve) => { release = resolve; }));
    const lost = h.message({ type: "daemon", connected: false });
    const reconnected = h.message({ type: "daemon", connected: true });
    const next = h.message({ type: "command", id: 6, tabId: 8, action: "watch" });
    await expect.poll(() => h.data.atcShared).toEqual([]);
    expect([...h.capturing]).toEqual([7]);
    release();
    await Promise.all([lost, reconnected, next]);
    expect([...h.capturing]).toEqual([]);
    expect(h.results).toEqual([]);
  });
});

describe("extension tab lifecycle events", () => {
  it("refreshes tabs after create, remove, move, and replace", async () => {
    const h = workerHarness();
    for (const name of ["onCreated", "onRemoved", "onMoved"]) {
      h.fire(name);
      await Promise.resolve();
    }
    h.fire("onReplaced", 20, 10);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.pushes()).toBeGreaterThanOrEqual(1);
  });
});
