export const PERF_BUDGETS: {
  versionMedianMs: number;
  doctorColdMs: number;
  doctorWarmMedianMs: number;
  daemonIdleRssMiB: number;
};
export interface PerfBaseline {
  at: string;
  platform: string;
  node: string;
  runs: number;
  versionMedianMs: number;
  doctorColdMs: number;
  doctorWarmMedianMs: number;
  daemonIdleRssMiB: number;
}
export function median(values: readonly number[]): number;
export function readRssMiB(pid: number): number | null;
export function collectPerfBaseline(options?: { runs?: number }): Promise<PerfBaseline>;
export function budgetFailures(result: PerfBaseline): Array<[string, number]>;
