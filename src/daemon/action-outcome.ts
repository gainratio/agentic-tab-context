/** How an action ended: what goes into the audit trail, and when "ok" would be untrue. */
import { AtcError, isAtcError } from "../contracts/errors.js";
import type { ActionResult, Target } from "../contracts/types.js";
import { describeTarget } from "../drivers/target.js";
import type { AuditEntry, AuditTrail } from "./audit.js";
import type { Resolved } from "./page-commands.js";

/** A successful synthetic action that changed nothing observable must not be reported as success (S-22). */
export function assertActionEffect(result: ActionResult): void {
  if (result.effect !== "no_visible_change") return;
  throw new AtcError("ACTION_NO_EFFECT", "the action ran but produced no observable URL, title, or DOM change", { ...result });
}

/** Record a sanitized action outcome; typed values and page content never enter the trail. */
export function recordAction(audit: AuditTrail, resolved: Resolved, method: string, result: ActionResult, target?: Target): void {
  audit.record({
    ...actionEntry(resolved, method, result.effect === "no_visible_change" ? "no_effect" : "ok", target),
    ...(result.effect === undefined ? {} : { effect: result.effect }),
    ...(result.approved === true ? { approved: true } : {}),
  });
}

/** Run `work`, and write down when the person said no or wasn't there to say yes. */
export async function recordRefusal<T>(audit: AuditTrail, resolved: Resolved, method: string, work: () => Promise<T>, target?: Target): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isAtcError(error) && error.code === "NOT_APPROVED") audit.record(actionEntry(resolved, method, "not_approved", target));
    throw error;
  }
}

function actionEntry({ ctx }: Resolved, method: string, outcome: string, target?: Target): Omit<AuditEntry, "at"> {
  return { workspaceId: ctx.workspaceId, event: "action", context: ctx.id, method, outcome, ...(target === undefined ? {} : { target: describeTarget(target) }) };
}
