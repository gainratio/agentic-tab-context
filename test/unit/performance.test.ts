/**
 * Published latency/memory regression guard. Thresholds live in
 * scripts/perf-baseline.mjs and the measured baseline in docs/ATC-PERFORMANCE.md.
 */
import { describe, expect, it } from "vitest";
import { PERF_BUDGETS, collectPerfBaseline, median, readRssMiB } from "../../scripts/perf-baseline.mjs";

describe("performance regression guard", () => {
  it("keeps the CLI, doctor, and idle daemon within the published budgets", async () => {
    const result = await collectPerfBaseline({ runs: 3 });
    expect(result.versionMedianMs).toBeLessThanOrEqual(PERF_BUDGETS.versionMedianMs);
    expect(result.doctorColdMs).toBeLessThanOrEqual(PERF_BUDGETS.doctorColdMs);
    expect(result.doctorWarmMedianMs).toBeLessThanOrEqual(PERF_BUDGETS.doctorWarmMedianMs);
    expect(result.daemonIdleRssMiB).toBeLessThanOrEqual(PERF_BUDGETS.daemonIdleRssMiB);
  }, 60_000);

  it("computes medians and reads the current process RSS", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    const rss = readRssMiB(process.pid);
    expect(rss).not.toBeNull();
    expect(rss).toBeGreaterThan(1);
  });
});
