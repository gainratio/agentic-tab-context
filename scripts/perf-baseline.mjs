/**
 * Reproducible local latency/memory baseline for the atc CLI and daemon.
 * Run after `npm run build`: `node scripts/perf-baseline.mjs`.
 * The regression guard in test/unit/performance.test.ts imports these helpers.
 */
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BIN = join(ROOT, "bin", "atc.js");

/** Regression ceilings, intentionally generous to absorb CI and container variance. */
export const PERF_BUDGETS = {
  versionMedianMs: 2000,
  doctorColdMs: 15_000,
  doctorWarmMedianMs: 4000,
  daemonIdleRssMiB: 256,
};

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function timedAtc(env, args) {
  const started = performance.now();
  try {
    await run(process.execPath, [BIN, ...args], { env: { ...process.env, ...env }, timeout: 30_000 });
  } catch (error) {
    if (typeof error.stdout !== "string") throw error;
  }
  return performance.now() - started;
}

/** Resident set size in MiB for a live process. */
export function readRssMiB(pid) {
  try {
    const fields = readFileSync(`/proc/${pid}/statm`, "utf8").trim().split(/\s+/);
    const residentPages = Number(fields[1]);
    if (Number.isFinite(residentPages)) return (residentPages * 4096) / (1024 * 1024);
  } catch {
    // Non-Linux, or the process already exited.
  }
  try {
    const kb = Number(execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" }).trim());
    if (Number.isFinite(kb)) return kb / 1024;
  } catch {
    // Handled by the caller as missing evidence.
  }
  return null;
}

/** Measure `atc --version`, doctor latency, and daemon idle RSS against a throwaway ATC_HOME. */
export async function collectPerfBaseline({ runs = 5 } = {}) {
  const home = mkdtempSync(join(tmpdir(), "atc-perf-"));
  const env = { ATC_HOME: home };
  try {
    const versionTimes = [];
    for (let index = 0; index < runs; index += 1) versionTimes.push(await timedAtc(env, ["--version"]));

    const doctorColdMs = await timedAtc(env, ["doctor"]);
    const doctorWarmTimes = [];
    for (let index = 0; index < Math.max(1, runs - 1); index += 1) doctorWarmTimes.push(await timedAtc(env, ["doctor"]));

    const report = await run(process.execPath, [BIN, "doctor"], { env: { ...process.env, ...env } });
    const daemon = JSON.parse(report.stdout.trim().split("\n").at(-1)).daemon;
    const daemonIdleRssMiB = readRssMiB(daemon.pid);
    if (daemonIdleRssMiB === null) throw new Error(`could not read RSS for daemon pid ${daemon.pid}`);

    return {
      at: new Date().toISOString(),
      platform: `${process.platform}-${process.arch}`,
      node: process.version,
      runs,
      versionMedianMs: median(versionTimes),
      doctorColdMs,
      doctorWarmMedianMs: median(doctorWarmTimes),
      daemonIdleRssMiB,
    };
  } finally {
    await run(process.execPath, [BIN, "shutdown"], { env: { ...process.env, ...env } }).catch(() => undefined);
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

export function budgetFailures(result) {
  return [
    ["versionMedianMs", PERF_BUDGETS.versionMedianMs],
    ["doctorColdMs", PERF_BUDGETS.doctorColdMs],
    ["doctorWarmMedianMs", PERF_BUDGETS.doctorWarmMedianMs],
    ["daemonIdleRssMiB", PERF_BUDGETS.daemonIdleRssMiB],
  ].filter(([key, budget]) => result[key] > budget);
}

async function main() {
  const runs = Number(process.argv.find((arg) => arg.startsWith("--runs="))?.slice(7)) || 5;
  const result = await collectPerfBaseline({ runs });
  const failures = budgetFailures(result);
  process.stdout.write(`${JSON.stringify({ ...result, budgets: PERF_BUDGETS, withinBudget: failures.length === 0 }, null, 2)}\n`);
  if (failures.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
