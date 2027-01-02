/**
 * `atc tabs` and `atc bind`: find the tab the user already has open and turn
 * it into a context. Re-binding the same tab reuses its context.
 */
import { AtcError } from "../contracts/errors.js";
import type { OkResponse } from "../contracts/protocol.js";
import type { AuditTrail } from "./audit.js";
import { openContexts } from "./context-resolve.js";
import type { BrowserDriver, BrowserName, BrowserSession, LiveTab, TabContext } from "../contracts/types.js";
import type { ExtensionBridge } from "../drivers/extension/bridge.js";
import { macosTabRefusal } from "../drivers/macos-tabs.js";
import { type Params, optionalBoolean, optionalBrowser, optionalString, parseBindOptions } from "./params.js";
import type { ContextRegistry } from "./registry.js";
import { isSensitiveUrl } from "./sensitive.js";
import { collectAllTabs, filterTabs, selectTabToBind } from "./tabs.js";

export interface BinderDeps {
  registry: ContextRegistry;
  now: () => Date;
  drivers: ReadonlyMap<BrowserName, BrowserDriver>;
  driverFor: (browser: BrowserName) => BrowserDriver;
  /** Record which driver owns a new context and close it if the browser goes away. */
  attach: (contextId: string, driver: BrowserDriver, session: BrowserSession) => void;
  onKeepAlive?: (contextId: string, reused: boolean) => Promise<void>;
  extensionBridge?: ExtensionBridge;
  extensionDriver?: BrowserDriver;
  macosTabs?: () => Promise<LiveTab[]>;
  audit?: AuditTrail;
}

export class TabBinder {
  private readonly pendingBindings = new Map<string, Promise<void>>();

  constructor(private readonly deps: BinderDeps) {}

  async tabs(params: Params): Promise<OkResponse> {
    const browser = optionalBrowser(params);
    const query = optionalString(params, "query");
    const active = optionalBoolean(params, "active");
    const filter = { ...(browser && { browser }), ...(query !== undefined && { query }), ...(active !== undefined && { active }) };
    return { ok: true, tabs: filterTabs(await this.discover(), filter) };
  }

  /** The CLI/agent binding path: sensitive tabs are refused unless the user shares them from the extension. */
  async bind(params: Params): Promise<OkResponse> {
    const options = parseBindOptions(params);
    const chosen = selectTabToBind(await this.discover(), options);
    if (chosen.source === "macos") throw macosTabRefusal(chosen);
    assertNotSensitive(chosen);
    assertSharedOrManaged(this.deps.registry, chosen);
    // Binding a tab never changes the active target by itself; `--use` is explicit.
    const bound = await this.bindSerialized(chosen, options.use === true, false, options.workspace);
    this.record("bind", chosen, bound, "bound");
    const open = openContexts(this.deps, options.workspace).length;
    if (open > 1) bound.next = `${open} tabs are shared, so pass --context ${String(bound.context)} with every command for this one`;
    if (options.keepAlive === true && typeof bound.context === "string") {
      await this.deps.onKeepAlive?.(bound.context, bound.reused === true);
      return { ...bound, keepAlive: true };
    }
    return bound;
  }

  /**
   * User-initiated share from the extension side panel/popup. Sensitive origins
   * are allowed because the user picked this tab, and `current` is left alone:
   * sharing a tab never retargets the agent's active context.
   */
  async shareFromExtension(tabId: string): Promise<OkResponse> {
    const chosen = (await this.discover()).find((tab) => tab.tabId === tabId && tab.source === "extension");
    if (chosen === undefined) {
      throw new AtcError("TARGET_NOT_FOUND", "that extension tab is no longer open", { tabId });
    }
    const bound = await this.bindSerialized(chosen, false, false);
    this.record("share", chosen, bound, "shared");
    return bound;
  }

  /** Record identifiers only: never the URL, title, or page content. */
  private record(event: "bind" | "share", tab: LiveTab, bound: OkResponse, outcome: string): void {
    const context = typeof bound.context === "string" ? bound.context : undefined;
    const host = hostOf(tab.url);
    this.deps.audit?.record({
      workspaceId: this.deps.registry.get(context ?? "")?.workspaceId ?? "default",
      event,
      ...(context === undefined ? {} : { context }),
      method: event,
      source: tab.source,
      ...(host === undefined ? {} : { host }),
      outcome,
    });
  }

  async discover(): Promise<LiveTab[]> {
    await this.deps.extensionBridge?.settle();
    const { registry, drivers, extensionDriver, macosTabs } = this.deps;
    return collectAllTabs({ registry, drivers, ...(extensionDriver && { extensionDriver }), ...(macosTabs && { macosTabs }) });
  }

  private reuse(existing: TabContext, chosen: LiveTab, makeCurrent: boolean): OkResponse {
    if (makeCurrent) this.deps.registry.setCurrent(existing.id);
    return this.bound(existing.id, chosen, true);
  }

  private bindSerialized(tab: LiveTab, makeCurrent: boolean, adoptIfNoCurrent: boolean, workspace?: string): Promise<OkResponse> {
    const previous = this.pendingBindings.get(tab.tabId) ?? Promise.resolve();
    const result = previous.then(() => this.bindSelected(tab, makeCurrent, adoptIfNoCurrent, workspace));
    const tail = result.then(() => undefined, () => undefined);
    this.pendingBindings.set(tab.tabId, tail);
    void tail.then(() => { if (this.pendingBindings.get(tab.tabId) === tail) this.pendingBindings.delete(tab.tabId); });
    return result;
  }

  private bindSelected(tab: LiveTab, makeCurrent: boolean, adoptIfNoCurrent: boolean, workspace?: string): Promise<OkResponse> {
    const { registry } = this.deps;
    const existing = registry.findOpenByTabId(tab.tabId) ?? (tab.context === undefined ? undefined : registry.get(tab.context));
    return existing?.status === "open"
      ? Promise.resolve(this.reuse(existing, tab, makeCurrent))
      : this.bindNew(tab, makeCurrent, adoptIfNoCurrent, workspace);
  }

  private async bindNew(chosen: LiveTab, makeCurrent: boolean, adoptIfNoCurrent: boolean, workspace?: string): Promise<OkResponse> {
    const driver = this.driverForTab(chosen);
    if (driver.bindTab === undefined) throw new AtcError("UNSUPPORTED_ACTION", `${chosen.source} tabs cannot be bound`);
    const session = await driver.bindTab(chosen.tabId);
    const { registry } = this.deps;
    const ctx = registry.create(
      {
        browser: chosen.browser, profile: "live", source: chosen.source, tabId: chosen.tabId,
        createdAt: this.deps.now().toISOString(), ...(workspace === undefined ? {} : { workspaceId: workspace }),
      },
      session,
    );
    this.deps.attach(ctx.id, driver, session);
    registry.updateLocation(ctx.id, { url: chosen.url, title: chosen.title });
    if (makeCurrent || (adoptIfNoCurrent && registry.current === null)) registry.setCurrent(ctx.id);
    return this.bound(ctx.id, chosen, false);
  }

  private bound(contextId: string, tab: LiveTab, reused: boolean): OkResponse {
    const { tabId, browser, source, url, title } = tab;
    return { ok: true, context: contextId, tabId, browser, source, url, title, current: this.deps.registry.current === contextId, reused };
  }

  private driverForTab(tab: LiveTab): BrowserDriver {
    if (tab.source === "extension" && this.deps.extensionDriver !== undefined) return this.deps.extensionDriver;
    return this.deps.driverFor(tab.browser);
  }
}

function assertNotSensitive(tab: LiveTab): void {
  if (!isSensitiveUrl(tab.url)) return;
  const host = hostOf(tab.url);
  const where = host === undefined ? "this tab" : `(${host})`;
  throw new AtcError(
    "ACTION_BLOCKED_SENSITIVE",
    `atc will not bind sensitive tab ${where}; open it from the ATC side panel to share it explicitly`,
  );
}

function hostOf(url: string): string | undefined {
  try {
    const host = new URL(url).host;
    return host === "" ? undefined : host;
  } catch {
    return undefined;
  }
}

function assertSharedOrManaged(registry: ContextRegistry, tab: LiveTab): void {
  if (tab.source !== "extension" || registry.findOpenByTabId(tab.tabId) !== undefined) return;
  throw new AtcError("TAB_NOT_SHARED", 'this tab isn\'t shared; ask the person to click the Tab Context icon on it and choose "Let my assistant use this tab"', { tabId: tab.tabId });
}
