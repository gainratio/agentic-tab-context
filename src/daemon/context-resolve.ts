/**
 * Shared context targeting for the daemon. Unqualified page commands never use
 * a global "current" pointer: with more than one open context they fail closed
 * with the candidate bindings (S-07).
 */
import { AtcError } from "../contracts/errors.js";
import type { Method, Request } from "../contracts/protocol.js";
import type { BrowserDriver, BrowserName, TabContext } from "../contracts/types.js";
import { type BindingList, listBindings } from "./bindings.js";
import { type KeepAliveTracker } from "./keepalive.js";
import { type Params, isRecord, optionalString, workspaceOf } from "./params.js";
import type { ContextRegistry } from "./registry.js";
import type { Resolved } from "./page-commands.js";

export interface ResolveDeps {
  registry: ContextRegistry;
  drivers: ReadonlyMap<BrowserName, BrowserDriver>;
  contextDrivers: ReadonlyMap<string, BrowserDriver>;
  keepAlive: KeepAliveTracker;
}

export function openContexts(deps: Pick<ResolveDeps, "registry">, workspace?: string): TabContext[] {
  return deps.registry
    .list()
    .filter((ctx) => ctx.status === "open")
    .filter((ctx) => workspace === undefined || ctx.workspaceId === workspace);
}

export function soleOpenContextId(deps: Pick<ResolveDeps, "registry">, workspace?: string): string | null {
  const open = openContexts(deps, workspace);
  return open.length === 1 ? (open[0]?.id ?? null) : null;
}

export function bindingList(registry: ContextRegistry, keepAlive: KeepAliveTracker, workspace?: string): BindingList["bindings"] {
  return listBindings(registry, {}, keepAlive, workspace).bindings;
}

export function resolveContext(deps: ResolveDeps, params: Params): Resolved {
  const workspace = workspaceOf(params);
  const explicit = optionalString(params, "context");
  if (explicit === undefined) assertNotAmbiguous(deps, workspace);
  const id = explicit ?? soleOpenContextId(deps, workspace);
  if (id === null) throw new AtcError("NO_CURRENT_CONTEXT", "no current context; share a tab or pass --context");
  return loadResolved(deps, id, workspace);
}

function assertNotAmbiguous(deps: ResolveDeps, workspace: string | undefined): void {
  const open = openContexts(deps, workspace);
  if (open.length > 1) {
    throw new AtcError("AMBIGUOUS_TARGET", "multiple tabs are shared; pass --context <ctx> (or --each) to choose one", {
      matched: open.length,
      contexts: bindingList(deps.registry, deps.keepAlive, workspace),
    });
  }
  if (open.length === 0) {
    if (workspace !== undefined) throw new AtcError("NO_CURRENT_CONTEXT", `no shared tabs in workspace ${workspace}`);
    throw new AtcError("NO_CURRENT_CONTEXT", "no current context; share a tab or pass --context", { bindings: bindingList(deps.registry, deps.keepAlive) });
  }
}

function loadResolved(deps: ResolveDeps, id: string, workspace: string | undefined): Resolved {
  const ctx = deps.registry.get(id);
  if (ctx === undefined) throw new AtcError("CONTEXT_NOT_FOUND", `no context ${id}`, { context: id });
  if (workspace !== undefined && ctx.workspaceId !== workspace) {
    throw new AtcError("CONTEXT_NOT_FOUND", `no context ${id} in workspace ${workspace}`, { context: id });
  }
  const session = deps.registry.session(id);
  const driver = deps.contextDrivers.get(id) ?? deps.drivers.get(ctx.browser);
  if (ctx.status === "closed" || session === undefined || driver === undefined) {
    throw new AtcError("CONTEXT_CLOSED", `context ${id} is closed`, { context: id });
  }
  return { ctx, session, driver };
}

const CONTEXT_METHODS: ReadonlySet<string> = new Set<Method>([
  "close", "goto", "back", "forward", "reload", "inspect", "screenshot", "console", "network", "click", "type", "select", "press", "upload", "keepalive",
]);

export interface RoutedRequest {
  key: string | null;
  request: Request;
}

/** Add the request's workspace/context only when it is unambiguous; never use global `current`. */
export function routeRequest(deps: ResolveDeps, req: Request, workspace?: string): RoutedRequest {
  const raw: unknown = req;
  if (!isRecord(raw) || typeof raw.method !== "string") return { key: null, request: req };
  if (raw.params !== undefined && !isRecord(raw.params)) return { key: null, request: req };
  const params = isRecord(raw.params) ? raw.params : {};
  const scoped = workspace === undefined || params.workspace !== undefined ? params : { ...params, workspace };
  if (!CONTEXT_METHODS.has(raw.method)) return { key: null, request: scoped === params ? req : { ...raw, params: scoped } as Request };
  if (raw.params !== undefined && raw.params.each === true) return { key: null, request: scoped === params ? req : { ...raw, params: scoped } as Request };
  if (typeof scoped.context === "string") return { key: scoped.context, request: { ...raw, params: scoped } as Request };
  const implicit = soleOpenContextId(deps, workspaceOf(scoped));
  if (implicit === null) return { key: null, request: scoped === params ? req : { ...raw, params: scoped } as Request };
  return { key: implicit, request: { ...raw, params: { ...scoped, context: implicit } } as Request };
}
