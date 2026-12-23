/**
 * Retention for screenshots written into the managed ATC screenshots folder
 * (including caller `--out` paths inside it). Paths outside that folder are
 * never touched unless the caller explicitly passes `--allow-outside`.
 */
import { lstat, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";

/** Remove PNG files older than `ttlMs` from `directory`. Returns the removed paths. */
export async function pruneScreenshots(directory: string, now: Date, ttlMs: number): Promise<string[]> {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) return [];
  const cutoff = now.getTime() - ttlMs;
  const removed: string[] = [];
  for (const path of await pngPaths(directory)) {
    if (await expiredPng(path, cutoff)) {
      await unlink(path).catch(() => undefined);
      removed.push(path);
    }
  }
  return removed;
}

async function pngPaths(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const found: string[] = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await pngPaths(path));
    else if (entry.isFile() && entry.name.endsWith(".png")) found.push(path);
  }
  return found;
}

async function expiredPng(path: string, cutoff: number): Promise<boolean> {
  try {
    const info = await lstat(path);
    return info.isFile() && info.mtimeMs < cutoff;
  } catch {
    return false;
  }
}
