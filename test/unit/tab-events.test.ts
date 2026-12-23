import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

function load() {
  const source = readFileSync(join(import.meta.dirname, "../../extension/sw/tab-events.js"), "utf8").replace(/export /g, "");
  const context = vm.createContext({ Promise } as Record<string, unknown>);
  vm.runInContext(source, context);
  return context as { replacedTab: (added: number, removed: number, deps: Record<string, unknown>) => Promise<unknown>; forgetTab: (id: number, deps: Record<string, unknown>) => Promise<unknown[]> };
}

describe("tab replacement reconciliation (S-20)", () => {
  it("forgets the removed tab, stops capture, and drops its permissions", async () => {
    const calls: string[] = [];
    const deps = {
      setWatched: async (id: number, watched: boolean) => calls.push(`watch:${id}:${String(watched)}`),
      dropKeepAlive: async (id: number) => calls.push(`keepalive:${id}`),
      sweepHostPermissions: async (id: number) => calls.push(`sweep:${id}`),
      scheduleChanged: () => calls.push("changed"),
    };
    await load().replacedTab(50, 40, deps);
    expect(calls).toEqual(["watch:40:false", "keepalive:40", "sweep:40", "changed"]);
  });

  it("does not claim the replacement tab as shared", async () => {
    const calls: string[] = [];
    const deps = {
      setWatched: async (id: number) => calls.push(`watch:${id}`),
      dropKeepAlive: async (id: number) => calls.push(`keepalive:${id}`),
      sweepHostPermissions: async (id: number) => calls.push(`sweep:${id}`),
      scheduleChanged: () => calls.push("changed"),
    };
    await load().replacedTab(999, 40, deps);
    expect(calls.join(",")).not.toContain("watch:999");
  });
});
