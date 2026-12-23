/**
 * Retention for screenshots written into the default ATC screenshots folder.
 * Caller-supplied `--out` paths are outside this policy and are never touched.
 */
import { lstat, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";

/** Remove PNG files older than `ttlMs` from `directory`. Returns the removed paths. */
export async function pruneScreenshots(directory: string, now: Date, ttlMs: number): Promise<string[]> {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) return [];
  const cutoff = now.getTime() - ttlMs;
  const removed: string[] = [];
  for (const name of await pngNames(directory)) {
    const path = join(directory, name);
    if (await expiredPng(path, cutoff)) {
      await unlink(path).catch(() => undefined);
      removed.push(path);
    }
  }
  return removed;
}

async function pngNames(directory: string): Promise<string[]> {
  try {
    return (await readdir(directory)).filter((name) => name.endsWith(".png"));
  } catch {
    return [];
  }
}

async function expiredPng(path: string, cutoff: number): Promise<boolean> {
  try {
    const info = await lstat(path);
    return info.isFile() && info.mtimeMs < cutoff;
  } catch {
    return false;
  }
}
