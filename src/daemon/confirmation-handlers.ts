/**
 * Daemon-level confirm/deny handling for pending destructive actions (S-13).
 */
import { AtcError } from "../contracts/errors.js";
import type { Method, OkResponse } from "../contracts/protocol.js";
import type { AuditTrail } from "./audit.js";
import { CONFIRMATION_ID_PATTERN, type ConfirmationStore, markConfirmed } from "./confirmations.js";
import { type Handler } from "./page-commands.js";
import { type Params, requireString } from "./params.js";

export interface ConfirmDeps {
  confirmations: ConfirmationStore;
  handlers: Record<Method, Handler>;
  audit: AuditTrail;
}

export async function confirmPending(deps: ConfirmDeps, params: Params): Promise<OkResponse> {
  const id = confirmationId(params);
  const pending = deps.confirmations.take(id);
  if (pending === undefined) throw new AtcError("INVALID_ARGUMENT", "unknown, expired, or already used confirmation");
  const handler = executableHandler(deps.handlers, pending.method);
  deps.audit.record({
    workspaceId: pending.workspaceId, event: "confirm", context: pending.context,
    method: pending.method, confirmation: id, outcome: "approved",
  });
  return handler(markConfirmed({ ...pending.params }));
}

export async function denyPending(deps: ConfirmDeps, params: Params): Promise<OkResponse> {
  const id = confirmationId(params);
  if (!deps.confirmations.deny(id)) throw new AtcError("INVALID_ARGUMENT", "unknown or expired confirmation");
  deps.audit.record({ workspaceId: "default", event: "deny", confirmation: id, outcome: "cancelled" });
  return { ok: true, denied: true, confirmation: id };
}

export function auditEntries(audit: AuditTrail, params: Params): OkResponse {
  const raw = params.limit;
  const limit = typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? raw : 100;
  return { ok: true, entries: audit.read(limit) };
}

function confirmationId(params: Params): string {
  const id = requireString(params, "id");
  if (!CONFIRMATION_ID_PATTERN.test(id)) throw new AtcError("INVALID_ARGUMENT", "confirmation id must look like cfm_0123abcd");
  return id;
}

function executableHandler(handlers: Record<Method, Handler>, method: string): Handler {
  const handler = handlers[method as Method];
  if (handler === undefined || method === "confirm" || method === "deny") {
    throw new AtcError("ACTION_FAILED", "the pending action is not executable");
  }
  return handler;
}
