import type { ActionResult } from "../contracts/types.js";
import { actionEffect, type PageSignature } from "./action-effect.js";

/** Attach a best-effort effect to a successful action without changing failures. */
export async function observedAction(
  run: () => Promise<ActionResult>,
  before: () => Promise<PageSignature | undefined>,
  after: () => Promise<PageSignature | null>,
): Promise<ActionResult> {
  const previous = await before().catch(() => undefined);
  const result = await run();
  await new Promise((resolve) => setTimeout(resolve, 60));
  const next = await after().catch(() => null);
  if (previous === undefined || next === null) return { ...result, effect: "unknown" };
  return { ...result, effect: actionEffect(previous, next) };
}
