import type { Frame, Page } from "playwright-core";
import { beforeEach, describe, expect, it } from "vitest";
import { withSecretsCovered } from "../../src/drivers/playwright/screenshot-mask.js";

let steps: string[];
beforeEach(() => { steps = []; });

const frame = (name: string): Frame => ({
  evaluate: async (script: string) => { steps.push(`${name}: ${/run\((.*)\)\)$/.exec(script)?.[1]}`); },
  isDetached: () => false,
}) as unknown as Frame;
const broken = (detached: boolean): Frame => ({
  evaluate: async () => { throw new Error("no script may run here"); },
  isDetached: () => detached,
}) as unknown as Frame;
const page = (...frames: Frame[]): Page => ({ frames: () => frames }) as unknown as Page;
const picture = async (): Promise<string> => { steps.push("picture"); return "saved"; };

describe("a screenshot of a managed window", () => {
  it("covers the secret fields in every frame before the picture and uncovers them after it", async () => {
    expect(await withSecretsCovered(page(frame("top"), frame("inner")), true, picture)).toBe("saved");
    expect(steps).toEqual(['top: {"op":"mask","all":true}', 'inner: {"op":"mask","all":true}', "picture", 'top: {"op":"unmask"}', 'inner: {"op":"unmask"}']);
  });

  it("uncovers them after a picture that failed", async () => {
    await expect(withSecretsCovered(page(frame("top")), false, async () => { throw new Error("capture failed"); })).rejects.toThrow("capture failed");
    expect(steps).toEqual(['top: {"op":"mask","all":false}', 'top: {"op":"unmask"}']);
  });

  it("isn't taken when a frame can't be covered, unless that frame is gone", async () => {
    await expect(withSecretsCovered(page(frame("top"), broken(false)), true, picture)).rejects.toThrow("no script may run here");
    expect(steps).not.toContain("picture");
    expect(await withSecretsCovered(page(frame("top"), broken(true)), true, picture)).toBe("saved");
  });
});
