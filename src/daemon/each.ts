import { AtcError } from "../contracts/errors.js";
import type { Method, Request, Response } from "../contracts/protocol.js";
import { openContexts } from "./context-resolve.js";
import { type Params, workspaceOf } from "./params.js";
import type { ContextRegistry } from "./registry.js";

/** Run one explicit action in every open tab of the workspace, and report what happened in each. */
export async function eachResponse(
  registry: ContextRegistry,
  { method, params }: { method: Method; params: Params },
  run: (request: Request) => Promise<Response>,
): Promise<Response> {
  if (params.context !== undefined) throw new AtcError("INVALID_ARGUMENT", "pass either a context or each, not both");
  const results: Array<Record<string, unknown>> = [];
  for (const { id } of openContexts({ registry }, workspaceOf(params))) {
    const response = await run({ method, params: { ...params, context: id, each: false } } as Request);
    results.push({ context: id, ...response });
  }
  return { ok: true, results };
}
