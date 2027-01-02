import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

class Input {
  readonly nodeType = 1;
  readonly tagName = "INPUT";
  type = "password";
  readonly value = "PASSWORD_SENTINEL";
  readonly id = "";
  readonly children: unknown[] = [];
  getAttribute(name: string) { return name === "type" ? this.type : name === "aria-label" ? "Password" : null; }
  closest() { return null; }
  getBoundingClientRect() { return { width: 100, height: 20 }; }
}

interface Agent {
  version: number;
  store: { watching: boolean; console: unknown[]; network: unknown[] };
  run(op: Record<string, unknown>): { aria?: string; ok?: boolean } & unknown[];
}

function agentHarness() {
  const source = ["page-agent-watch.js", "page-agent-actions.js", "page-agent-match.js", "page-agent-snapshot.js", "page-agent.js"].map((name) => readFileSync(join(import.meta.dirname, "../../extension", name), "utf8")).join("\n");
  const listeners = new Set<unknown>();
  const input = new Input();
  const originalCalls: unknown[][] = [];
  const originalLog = (...args: unknown[]) => { originalCalls.push(args); };
  const originalFetch = async () => ({ status: 200 });
  const context = vm.createContext({
    URL, Element: Input, HTMLInputElement: Input, HTMLSelectElement: class {}, CSS: { escape: (value: string) => value },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    document: { title: "Login", body: { querySelectorAll: () => [input] }, querySelector: () => null },
    location: { href: "https://example.test/" }, fetch: originalFetch,
    console: { log: originalLog, info: originalLog, warn: originalLog, error: originalLog },
    addEventListener: (_name: string, fn: unknown) => listeners.add(fn), removeEventListener: (_name: string, fn: unknown) => listeners.delete(fn),
  });
  vm.runInContext(source, context);
  return { context, source, input, listeners, originalLog, originalCalls, originalFetch, agent: context.__atcAgent as Agent };
}

describe("something that only a newer atc knows is refused by name, before anything happens", () => {
  const label = "the button";
  const target = { kind: "role", role: "button" };

  it.each([
    ["an operation", { op: "zoom" }, "zoom"],
    ["a field of an operation", { op: "press", key: "Enter", twice: true }, "twice"],
    ["an action", { op: "act", action: "hover", target, label }, "hover"],
    ["a way to find something", { op: "act", action: "click", target: { kind: "xpath", xpath: "//button" }, label }, "xpath"],
    ["a field of a target", { op: "act", action: "click", target: { ...target, inside: "Red shirt" }, label }, "inside"],
    ["a field of an upload's target", { op: "upload", files: [], target: { ...target, inside: "Red shirt" }, label }, "inside"],
    ["a name for something without a role", { op: "act", action: "click", target: { kind: "text", text: "Yes", name: "Yes" }, label }, "name"],
  ])("%s", (_what, op, unknown) => {
    const h = agentHarness();
    expect(h.agent.run(op)).toMatchObject({ ok: false, error: "INVALID_ARGUMENT", message: expect.stringContaining(`"${unknown}"`) });
  });
});

describe("shared page agent privacy and capture lifetime", () => {
  it("omits the existing value of a password input and marks provenance as untrusted-page (S-05)", () => {
    const h = agentHarness();
    const result = h.agent.run({ op: "inspect" }) as { aria?: string; provenance?: string };
    expect(result.aria).toContain("Password");
    expect(result.aria).not.toContain("PASSWORD_SENTINEL");
    expect(result.provenance).toBe("untrusted-page");
  });

  it("rejects an oversized inspect snapshot with SNAPSHOT_TOO_LARGE before it leaves the page", () => {
    const h = agentHarness();
    const result = h.agent.run({ op: "inspect", maxChars: 1 }) as { ok?: boolean; error?: string; length?: number; limit?: number };
    expect(result).toMatchObject({ ok: false, error: "SNAPSHOT_TOO_LARGE", limit: 1 });
    expect(result.length).toBeGreaterThan(1);
  });

  it("truncates oversized log entries to 4 KiB and enforces the 256 KiB total buffer cap (S-24)", () => {
    const h = agentHarness();
    h.agent.run({ op: "watch" });
    vm.runInContext(`console.log("x".repeat(10000))`, h.context);
    const [first] = h.agent.run({ op: "logs", kind: "console", since: 0 }) as Array<{ text: string }>;
    expect(first?.text.length).toBeLessThanOrEqual(4096);
    expect(first?.text.endsWith("...[truncated]")).toBe(true);

    for (let i = 0; i < 120; i += 1) {
      vm.runInContext(`console.log("${i}-" + "y".repeat(3500))`, h.context);
    }
    const entries = h.agent.run({ op: "logs", kind: "console", since: 0 }) as Array<{ text: string }>;
    const totalBytes = entries.reduce((sum, item) => sum + JSON.stringify(item).length, 0);
    expect(totalBytes).toBeLessThanOrEqual(262144);
    expect(entries.length).toBeLessThan(80);
  });

  it("keeps an observed password redacted after the same input is revealed", () => {
    const h = agentHarness();
    expect(h.agent.run({ op: "inspect" }).aria).not.toContain("PASSWORD_SENTINEL");
    h.input.type = "text";
    vm.runInContext(h.source, h.context);
    expect(h.agent.run({ op: "inspect" }).aria).not.toContain("PASSWORD_SENTINEL");
  });

  it("stops capture, restores hooks and clears buffers on unwatch", () => {
    const h = agentHarness();
    h.agent.run({ op: "watch" });
    vm.runInContext('console.log("bound")', h.context);
    expect(h.agent.store.console).toHaveLength(1);
    expect(h.agent.run({ op: "unwatch" })).toEqual({ ok: true });
    expect(h.context.console.log).toBe(h.originalLog);
    expect(h.context.fetch).toBe(h.originalFetch);
    expect(h.listeners.size).toBe(0);
    vm.runInContext('console.log("unbound")', h.context);
    expect(h.agent.run({ op: "logs", kind: "console", since: 0 })).toEqual([]);
    expect(h.agent.store.watching).toBe(false);
  });

  it("does not duplicate logs if the page wrapped a previous capture hook", () => {
    const h = agentHarness();
    h.agent.run({ op: "watch" });
    vm.runInContext('const previous = console.log; console.log = (...args) => previous(...args);', h.context);
    h.agent.run({ op: "unwatch" });
    h.agent.run({ op: "watch" });
    vm.runInContext('console.log("new binding")', h.context);
    expect(h.agent.store.console).toHaveLength(1);
  });

  it("preserves console calls whose arguments cannot be converted to strings", () => {
    const h = agentHarness();
    h.agent.run({ op: "watch" });
    expect(() => vm.runInContext('console.log(Object.create(null))', h.context)).not.toThrow();
    expect(h.originalCalls).toHaveLength(1);
    expect(Object.getPrototypeOf(h.originalCalls[0]?.[0])).toBeNull();
    expect(h.agent.store.console).toHaveLength(1);
  });

  it("ignores a fetch started by an earlier binding after rewatch", async () => {
    const h = agentHarness();
    let release!: () => void;
    h.context.fetch = () => new Promise((resolve) => { release = () => resolve({ status: 200 }); });
    h.agent.run({ op: "watch" });
    const pending = vm.runInContext('fetch("/old-binding")', h.context) as Promise<unknown>;
    h.agent.run({ op: "unwatch" });
    h.agent.run({ op: "watch" });
    release();
    await pending;
    expect(h.agent.store.network).toEqual([]);
  });

  it("requires reload when legacy capture hooks cannot be safely removed", () => {
    const h = agentHarness();
    const prior = { version: 1, store: { watching: true, console: ["old"], network: ["old"] }, record() {}, run() {} };
    h.context.__atcAgent = prior;
    expect(() => vm.runInContext(h.source, h.context)).toThrow(/ATC_RELOAD_REQUIRED/);
    expect(prior.store.console).toEqual([]);
    expect(prior.store.network).toEqual([]);
    expect(() => vm.runInContext(h.source, h.context)).toThrow(/ATC_RELOAD_REQUIRED/);
  });
});
