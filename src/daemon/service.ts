/**
 * DaemonService: maps protocol requests onto the registry and browser drivers.
 * Every outcome is a `Response`; nothing throws out of `handle`.
 */
import { AtcError } from "../contracts/errors.js";
import { TEMPORARY_PROFILE } from "../contracts/patterns.js";
import { AuditTrail } from "./audit.js";
import type { Method, OkResponse, Paths, Request, Response } from "../contracts/protocol.js";
import type { BrowserDriver, BrowserName, BrowserSession, DriverFactory, LiveTab } from "../contracts/types.js";
import { DAEMON_PROTOCOL_VERSION, PACKAGE_VERSION } from "../contracts/version.js";
import type { ExtensionBridge } from "../drivers/extension/bridge.js";
import { TabBinder } from "./binding.js";
import { bindingList, resolveContext, routeRequest, soleOpenContextId, type RoutedRequest } from "./context-resolve.js";
import { bindingsResponse } from "./bindings.js";
import { doctorReport } from "./doctor.js";
import { eachResponse } from "./each.js";
import { KeepAliveTracker, applyKeepAlive, syncLiveTabs } from "./keepalive.js";
import { type Handler, PageCommands, refreshLocation } from "./page-commands.js";
import { type Params, assertMeansThisProcess, openOptions, optionalBoolean, optionalNonNegativeInteger, requireBrowser, requireString, workspaceOf } from "./params.js";
import type { ContextRegistry } from "./registry.js";
import { refuseUnknown } from "./request-fields.js";
import { noCurrent, parseRequest, redact, toErrorResponse, typedValueOf } from "./responses.js";
import { extensionTabToOpen } from "./tabs.js";

export interface DaemonServiceDeps {
  registry: ContextRegistry; driverFactory: DriverFactory; paths: Paths;
  env?: NodeJS.ProcessEnv; now?: () => Date;
  extensionBridge?: ExtensionBridge; extensionDriver?: BrowserDriver; macosTabs?: () => Promise<LiveTab[]>;
}
export type { RoutedRequest };

export class DaemonService {
  private readonly registry: ContextRegistry;
  private readonly keepAlive = new KeepAliveTracker();
  private readonly env: NodeJS.ProcessEnv;
  private readonly now: () => Date;
  private readonly drivers = new Map<BrowserName, BrowserDriver>();
  private readonly contextDrivers = new Map<string, BrowserDriver>();
  private readonly shutdownListeners: Array<() => void> = [];
  private readonly binder: TabBinder;
  private readonly handlers: Record<Method, Handler>;
  private readonly audit: AuditTrail;

  constructor(private readonly deps: DaemonServiceDeps) {
    this.registry = deps.registry;
    this.env = deps.env ?? process.env;
    this.now = deps.now ?? (() => new Date());
    this.audit = new AuditTrail(deps.paths.auditLog, this.now);
    this.binder = new TabBinder({
      ...deps, now: this.now, drivers: this.drivers, driverFor: (browser) => this.driverFor(browser),
      attach: (id, driver, session) => this.attach(id, driver, session),
      onKeepAlive: (id, reused) => this.enableBoundKeepAlive(id, reused), audit: this.audit,
    });
    const page = new PageCommands({ registry: this.registry, keepAlive: this.keepAlive, paths: deps.paths, env: this.env, now: this.now, resolve: (p) => resolveContext(this.resolveDeps(), p), audit: this.audit });
    this.handlers = { ...this.contextHandlers(), ...page.handlers() };
    deps.extensionBridge?.onTabsChanged((_key, tabs) => syncLiveTabs(this.registry, this.keepAlive, tabs));
  }

  async handle(req: Request): Promise<Response> {
    const secret = typedValueOf(req);
    try {
      const { method, params } = parseRequest(req);
      if (optionalBoolean(params, "each") === true) return await eachResponse(this.registry, { method, params }, (request) => this.handle(request));
      return await this.handlers[method](params);
    } catch (err) {
      return redact(toErrorResponse(err), secret);
    }
  }

  /** User-initiated share: no active change, and the sensitive-tab gate is bypassed. */
  async shareFromExtension(tabId: string): Promise<string> {
    const res = await this.binder.shareFromExtension(tabId);
    if (typeof res.context !== "string") throw new AtcError("INTERNAL", "share did not return a context");
    return res.context;
  }

  /** User unshare from the side panel: close the context and record the audit event. */
  async unshareFromExtension(context: string): Promise<void> {
    const resolved = resolveContext(this.resolveDeps(), { context });
    this.audit.record({ workspaceId: resolved.ctx.workspaceId, event: "unshare", context, outcome: "closed" });
    await this.closeContext(context);
  }

  route(req: Request, workspace?: string): RoutedRequest {
    return routeRequest(this.resolveDeps(), req, workspace);
  }

  onShutdown(listener: () => void): void { this.shutdownListeners.push(listener); }
  async closeAll(): Promise<void> { await Promise.allSettled(this.registry.openSessions().map(({ id }) => this.closeContext(id))); }

  private contextHandlers(): Pick<Record<Method, Handler>, "open" | "tabs" | "bind" | "bindings" | "list" | "use" | "current" | "close" | "doctor" | "ping" | "shutdown" | "audit"> {
    return {
      open: (p) => this.open(p),
      tabs: (p) => this.binder.tabs(p),
      bind: (p) => this.binder.bind(p),
      bindings: (p) => Promise.resolve(bindingsResponse(this.registry, p, this.keepAlive)),
      list: (p) => Promise.resolve({ ok: true, ...this.registry.snapshot(workspaceOf(p)) }),
      use: (p) => this.use(p),
      current: (p) => this.currentContext(p),
      close: (p) => this.close(p),
      doctor: () => this.doctor(),
      ping: () => Promise.resolve({ ok: true, pid: process.pid, protocol: DAEMON_PROTOCOL_VERSION, version: PACKAGE_VERSION }),
      shutdown: (p) => this.shutdown(p),
      audit: (p) => Promise.resolve({ ok: true, entries: this.audit.read(optionalNonNegativeInteger(p, "limit")) }),
    };
  }

  private async open(params: Params): Promise<OkResponse> {
    const browser = requireBrowser(params);
    if (browser === "extension") return this.openFrontTab(params);
    const options = openOptions(params, this.env);
    const profile = options.profile ?? TEMPORARY_PROFILE;
    const makeCurrent = optionalBoolean(params, "use") ?? false;
    const workspace = workspaceOf(params);
    const driver = this.driverFor(browser);
    const session = await driver.open(options);
    const identity = session.tabId === undefined ? {} : { source: "managed" as const, tabId: session.tabId };
    const ctx = this.registry.create({ browser, profile, ...identity, createdAt: this.now().toISOString(), ...(workspace === undefined ? {} : { workspaceId: workspace }) }, session);
    this.attach(ctx.id, driver, session);
    await refreshLocation(this.registry, ctx.id, driver, session, this.keepAlive);
    if (this.registry.session(ctx.id) === session && (makeCurrent || this.registry.current === null)) this.registry.setCurrent(ctx.id);
    this.audit.record({ workspaceId: ctx.workspaceId, event: "open", context: ctx.id, method: "open", source: "managed", outcome: "created" });
    return { ok: true, context: ctx.id, browser, profile, current: this.registry.current === ctx.id };
  }

  /** The person's own browser is open already, with its own profile, so there is nothing to choose but the tab. */
  private async openFrontTab({ browser, ...params }: Params): Promise<OkResponse> {
    refuseUnknown(params, { use: true, workspace: true }, `open ${String(browser)}`);
    const { tabId } = await extensionTabToOpen(this.deps.extensionDriver);
    return this.binder.bind({ ...params, tab: tabId });
  }

  private async doctor(): Promise<OkResponse> {
    const { paths, extensionBridge } = this.deps;
    const tabs = await this.binder.discover();
    const base = { paths, env: this.env, tabs, openContexts: this.registry.openSessions().length, current: this.registry.current };
    return doctorReport(extensionBridge === undefined ? base : { ...base, bridge: extensionBridge });
  }

  private use(params: Params): Promise<OkResponse> {
    requireString(params, "context");
    const { ctx } = resolveContext(this.resolveDeps(), params);
    this.registry.setCurrent(ctx.id);
    this.audit.record({ workspaceId: ctx.workspaceId, event: "activate", context: ctx.id, outcome: "current" });
    return Promise.resolve({ ok: true, context: ctx.id });
  }
  private currentContext(params: Params): Promise<OkResponse> {
    const workspace = workspaceOf(params);
    const id = this.registry.snapshot(workspace).current ?? soleOpenContextId(this.resolveDeps(), workspace);
    if (id === null) throw noCurrent(bindingList(this.registry, this.keepAlive, workspace));
    return Promise.resolve({ ok: true, context: id });
  }
  private async close(params: Params): Promise<OkResponse> {
    const { ctx } = resolveContext(this.resolveDeps(), params);
    this.audit.record({ workspaceId: ctx.workspaceId, event: "close", context: ctx.id, outcome: "closed" });
    await this.closeContext(ctx.id);
    return { ok: true, context: ctx.id };
  }
  private async shutdown(params: Params): Promise<OkResponse> {
    assertMeansThisProcess(params);
    await this.closeAll();
    const listeners = this.shutdownListeners.splice(0);
    setImmediate(() => listeners.forEach((listener) => listener()));
    return { ok: true };
  }
  private async closeContext(id: string): Promise<void> {
    const ctx = this.registry.get(id);
    this.keepAlive.disable(id);
    const session = this.registry.markClosed(id);
    const driver = this.contextDrivers.get(id) ?? (ctx === undefined ? undefined : this.drivers.get(ctx.browser));
    this.contextDrivers.delete(id);
    if (session !== undefined && driver !== undefined) await driver.close(session);
  }
  private attach(id: string, driver: BrowserDriver, session: BrowserSession): void {
    this.contextDrivers.set(id, driver);
    driver.onDisconnect(session, () => {
      if (this.registry.session(id) !== session) return;
      this.keepAlive.disable(id);
      this.registry.markClosed(id);
      this.contextDrivers.delete(id);
    });
  }
  private async enableBoundKeepAlive(id: string, reused: boolean): Promise<void> {
    try { await applyKeepAlive(resolveContext(this.resolveDeps(), { context: id }), this.registry, this.keepAlive, true); }
    catch (error) { if (!reused) await this.closeContext(id); throw error; }
  }
  private resolveDeps(): { registry: ContextRegistry; drivers: ReadonlyMap<BrowserName, BrowserDriver>; contextDrivers: ReadonlyMap<string, BrowserDriver>; keepAlive: KeepAliveTracker } {
    return { registry: this.registry, drivers: this.drivers, contextDrivers: this.contextDrivers, keepAlive: this.keepAlive };
  }

  private driverFor(browser: BrowserName): BrowserDriver {
    const driver = this.drivers.get(browser) ?? this.deps.driverFactory(browser);
    this.drivers.set(browser, driver);
    return driver;
  }
}
