import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { withScreenshotRedaction } from "../../src/drivers/playwright/screenshot-mask.js";

function fakePage(calls: string[]): Page {
  return {
    evaluate: async (script: string) => {
      calls.push(script.includes("mask.remove()") ? "unmask" : "mask");
    },
  } as unknown as Page;
}

describe("managed screenshot masking", () => {
  it("masks before the capture and unmasks after it", async () => {
    const calls: string[] = [];
    const saved = await withScreenshotRedaction(fakePage(calls), true, async () => {
      calls.push("capture");
      return "saved";
    });
    expect(saved).toBe("saved");
    expect(calls).toEqual(["mask", "capture", "unmask"]);
  });

  it("unmasks even when the capture fails, and skips masking when opted out", async () => {
    const calls: string[] = [];
    await expect(withScreenshotRedaction(fakePage(calls), true, async () => {
      calls.push("capture");
      throw new Error("capture failed");
    })).rejects.toThrow("capture failed");
    expect(calls).toEqual(["mask", "capture", "unmask"]);

    const skipped: string[] = [];
    await withScreenshotRedaction(fakePage(skipped), false, async () => { skipped.push("capture"); });
    expect(skipped).toEqual(["capture"]);
  });
});
