/** Covers secret fields for a screenshot of a managed window, with the same page code as the extension. */
import type { Page } from "playwright-core";
import { type PageOp, pageExpression } from "../page-agent.js";

/** Cover them for the duration of `work`, always restoring the page. `all` also covers what atc can't look into. */
export async function withSecretsCovered<T>(page: Page, all: boolean, work: () => Promise<T>): Promise<T> {
  try {
    await inEveryFrame(page, { op: "mask", all });
    return await work();
  } finally {
    await inEveryFrame(page, { op: "unmask" }).catch(() => undefined);
  }
}

async function inEveryFrame(page: Page, op: PageOp): Promise<void> {
  await Promise.all(page.frames().map(async (frame) => {
    try {
      await frame.evaluate(pageExpression(op));
    } catch (error) {
      if (!frame.isDetached()) throw error; // One that is gone can't be in the picture.
    }
  }));
}
