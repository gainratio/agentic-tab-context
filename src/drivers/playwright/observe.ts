/** Bounded before/after effect observation for managed Playwright pages. */
import type { Page } from "playwright-core";
import type { ActionResult } from "../../contracts/types.js";
import { observedAction } from "../action-observe.js";
import { pageExpression, toPageSignature } from "../page-agent.js";

export function observePlaywrightAction(page: Page, run: () => Promise<ActionResult>): Promise<ActionResult> {
  return observedAction(run, () => signature(page), () => signature(page));
}

async function signature(page: Page) {
  return toPageSignature(JSON.parse(await page.evaluate<string>(pageExpression({ op: "signature" }))) as unknown);
}
