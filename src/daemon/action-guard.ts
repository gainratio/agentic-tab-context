/**
 * Destructive-action confirmation gate (S-13). The driver classifies the
 * requested action against the live page; commit actions are held as a
 * single-use pending request instead of executing immediately.
 */
import { AtcError } from "../contracts/errors.js";
import type { ActionRiskRequest, ActionResult } from "../contracts/types.js";
import { describeTarget } from "../drivers/target.js";
import type { AuditTrail } from "./audit.js";
import { type ConfirmationStore, isConfirmed } from "./confirmations.js";
import type { Params } from "./params.js";
import type { Resolved } from "./page-commands.js";

export interface ActionGuardDeps {
  params: Params;
  resolved: Resolved;
  method: string;
  request: ActionRiskRequest;
  confirmations: ConfirmationStore;
  audit?: AuditTrail;
}

export async function guardAction(deps: ActionGuardDeps): Promise<void> {
  const { params, resolved, method, request, confirmations, audit } = deps;
  if (isConfirmed(params) || resolved.driver.actionRisk === undefined) return;
  const risk = await resolved.driver.actionRisk(resolved.session, request);
  if (risk.risk !== "commit") return;
  const pending = createPending(confirmations, params, resolved, method, risk.summary);
  audit?.record({
    workspaceId: resolved.ctx.workspaceId, event: "confirmation_required", context: resolved.ctx.id,
    method, risk: risk.risk, confirmation: pending.id, target: risk.summary,
  });
  throw new AtcError(
    "CONFIRMATION_REQUIRED",
    `confirmation required for ${method}: ${risk.summary}. Run \`atc confirm ${pending.id}\` to approve or \`atc deny ${pending.id}\` to cancel.`,
    { confirmation: pending.id, summary: risk.summary, method },
  );
}

/** A successful synthetic action that changed nothing observable must not be reported as success (S-22). */
export function assertActionEffect(result: ActionResult): void {
  if (result.effect !== "no_visible_change") return;
  throw new AtcError("ACTION_NO_EFFECT", "the action ran but produced no observable URL, title, or DOM change", {
    matched: result.matched,
    effect: result.effect,
  });
}

/** Record a sanitized action outcome; typed values and page content never enter the trail. */
export function recordAction(
  audit: AuditTrail | undefined,
  resolved: Resolved,
  method: string,
  result: ActionResult,
  target?: Params["target"],
): void {
  audit?.record({
    workspaceId: resolved.ctx.workspaceId,
    event: "action",
    context: resolved.ctx.id,
    method,
    outcome: result.effect === "no_visible_change" ? "no_effect" : "ok",
    ...(result.effect === undefined ? {} : { effect: result.effect }),
    ...(target === undefined ? {} : { target: describeTarget(target as never) }),
  });
}

function createPending(
  confirmations: ConfirmationStore,
  params: Params,
  resolved: Resolved,
  method: string,
  summary: string,
) {
  return confirmations.create({
    method,
    params: { ...params, context: resolved.ctx.id },
    context: resolved.ctx.id,
    workspaceId: resolved.ctx.workspaceId,
    summary,
  });
}
