import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AtcError } from "../../src/contracts/errors.js";
import { DEFAULT_INSPECT_MAX_CHARS, DEFAULT_SCREENSHOT_TTL_MS, resolveInspectMaxChars, resolveScreenshotTtlMs } from "../../src/daemon/limits.js";
import { pruneScreenshots } from "../../src/daemon/screenshot-retention.js";

let home: string | null = null;
afterEach(async () => {
  if (home !== null) await rm(home, { recursive: true, force: true });
  home = null;
});

describe("screenshot retention (S-15)", () => {
  it("prunes only PNG files older than the TTL and ignores other files", async () => {
    home = await mkdtemp(join(tmpdir(), "atc-shots-"));
    const now = new Date("2026-12-23T12:00:00.000Z");
    const old = join(home, "old.png");
    const fresh = join(home, "fresh.png");
    const note = join(home, "notes.txt");
    for (const path of [old, fresh, note]) await writeFile(path, "x");
    await utimes(old, new Date("2026-12-22T10:00:00.000Z"), new Date("2026-12-22T10:00:00.000Z"));
    await utimes(fresh, new Date("2026-12-23T11:00:00.000Z"), new Date("2026-12-23T11:00:00.000Z"));
    await utimes(note, new Date("2026-12-20T10:00:00.000Z"), new Date("2026-12-20T10:00:00.000Z"));

    expect(await pruneScreenshots(home, now, DEFAULT_SCREENSHOT_TTL_MS)).toEqual([old]);
    await expect(readFile(old, "utf8")).rejects.toThrow();
    expect(await readFile(fresh, "utf8")).toBe("x");
    expect(await readFile(note, "utf8")).toBe("x");
  });

  it("does nothing when the TTL is disabled or the folder does not exist", async () => {
    home = await mkdtemp(join(tmpdir(), "atc-shots-"));
    const old = join(home, "old.png");
    await writeFile(old, "x");
    await utimes(old, new Date("2020-01-01T00:00:00.000Z"), new Date("2020-01-01T00:00:00.000Z"));
    expect(await pruneScreenshots(home, new Date(), 0)).toEqual([]);
    expect(await pruneScreenshots(join(home, "missing"), new Date(), 1)).toEqual([]);
  });

  it("rejects malformed env limits instead of silently falling back", () => {
    expect(() => resolveScreenshotTtlMs({ ATC_SCREENSHOT_TTL_MS: "1.5" })).toThrow(AtcError);
    expect(() => resolveScreenshotTtlMs({ ATC_SCREENSHOT_TTL_MS: "nope" })).toThrow(AtcError);
    expect(resolveScreenshotTtlMs({ ATC_SCREENSHOT_TTL_MS: "0" })).toBe(0);
    expect(resolveInspectMaxChars({ ATC_INSPECT_MAX_CHARS: "250" })).toBe(250);
    expect(resolveInspectMaxChars({})).toBe(DEFAULT_INSPECT_MAX_CHARS);
    expect(() => resolveInspectMaxChars({ ATC_INSPECT_MAX_CHARS: "-1" })).toThrow(AtcError);
  });
});
