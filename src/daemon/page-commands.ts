/**
 * Page-level commands on a resolved context: navigation, inspect, actions,
 * screenshots, and console/network reads.
 */
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assertSafeScreenshotPath, assertSafeUploadPath, assertScreenshotRetentionBoundary } from "../contracts/path-policy.js";
import type { Method, OkResponse, Paths } from "../contracts/protocol.js";
import type { ActionRiskRequest, ActionResult, BrowserDriver, BrowserSession, TabContext } from "../contracts/types.js";
import { assertActionEffect, guardAction, recordAction } from "./action-guard.js";
import type { AuditTrail } from "./audit.js";
import type { ConfirmationStore } from "./confirmations.js";
import { type KeepAliveTracker, assertSessionAlive, keepAliveCommand } from "./keepalive.js";
import { assertSnapshotFits, resolveInspectMaxChars, resolveScreenshotTtlMs } from "./limits.js";
import { redactEntries } from "./log-shape.js";
import { type Params, optionalBoolean, optionalNonNegativeInteger, optionalString, requireString, requireTarget } from "./params.js";
import { redactText, redactUrl } from "./redaction.js";
import type { ContextRegistry } from "./registry.js";
import { fileTimestamp } from "./responses.js";
import { pruneScreenshots } from "./screenshot-retention.js";
import { describeTarget } from "../drivers/target.js";
import { isRelativeUrl, resolveGotoUrl } from "./url.js";

export interface Resolved {
  ctx: TabContext;
  session: BrowserSession;
  driver: BrowserDriver;
}

export type Handler = (params: Params) => Promise<OkResponse>;
export type PageMethod = "goto" | "back" | "forward" | "reload" | "inspect" | "screenshot" | "console" | "network" | "click" | "type" | "select" | "press" | "upload" | "keepalive";
type DriverOp<T> = (driver: BrowserDriver, session: BrowserSession, params: Params) => Promise<T>;
type EntriesOp = (driver: BrowserDriver, session: BrowserSession, since: number) => Promise<Array<{ seq: number }>>;

export interface PageDeps {
  registry: ContextRegistry;
  keepAlive: KeepAliveTracker;
  paths: Paths;
  env?: NodeJS.ProcessEnv;
  now: () => Date;
  resolve: (params: Params) => Resolved;
  confirmations: ConfirmationStore;
  audit?: AuditTrail;
}

/** Record the tab's latest URL/title; a stale value in `atc list` is harmless, so failures are ignored. */
export async function refreshLocation(
  registry: ContextRegistry,
  id: string,
  driver: BrowserDriver,
  session: BrowserSession,
  keepAlive?: KeepAliveTracker,
): Promise<void> {
  try {
    const loc = await driver.location(session);
    registry.updateLocation(id, loc);
    keepAlive?.observeUrl(id, loc.url);
  } catch {
    // Location is informational only.
  }
}

export class PageCommands {
  constructor(private readonly deps: PageDeps) {}

  handlers(): Record<PageMethod, Handler> & Partial<Record<Method, Handler>> {
    return {
      goto: (p) => this.goto(p),
      back: (p) => this.navigate(p, (d, s) => d.back(s), undefined, { action: "navigate" }, "back"),
      forward: (p) => this.navigate(p, (d, s) => d.forward(s), undefined, { action: "navigate" }, "forward"),
      reload: (p) => this.navigate(p, (d, s) => d.reload(s), undefined, { action: "navigate" }, "reload"),
      inspect: (p) => this.inspect(p),
      screenshot: (p) => this.screenshot(p),
      console: (p) => this.logEntries(p, (d, s, since) => d.console(s, since)),
      network: (p) => this.logEntries(p, (d, s, since) => d.network(s, since)),
      click: (p) => this.act(p, "click", (d, s, r) => d.click(s, requireTarget(r))),
      type: (p) => this.act(p, "type", (d, s, r) => d.type(s, requireTarget(r), requireString(r, "value"))),
      select: (p) => this.act(p, "select", (d, s, r) => d.select(s, requireTarget(r), requireString(r, "value"))),
      ...this.pageActions(),
    };
  }

  private pageActions(): Pick<Record<PageMethod, Handler>, "press" | "upload" | "keepalive"> {
    return {
      press: (p) => this.press(p),
      upload: (p) => this.upload(p),
      keepalive: (p) => keepAliveCommand(this.deps.resolve, this.deps.registry, this.deps.keepAlive, p),
    };
  }

  private async goto(params: Params): Promise<OkResponse> {
    const url = requireString(params, "url");
    const resolved = this.deps.resolve(params);
    const base = isRelativeUrl(url) ? await currentUrl(resolved) : undefined;
    const target = resolveGotoUrl(url, base);
    const res = await this.navigate(params, (d, s) => d.navigate(s, target), resolved, { action: "navigate", url: target });
    this.deps.keepAlive.recordIntentionalUrl(resolved.ctx.id, typeof res.url === "string" ? res.url : target);
    return res;
  }

  private async navigate(params: Params, op: DriverOp<void>, pre?: Resolved, risk?: ActionRiskRequest, method = "goto"): Promise<OkResponse> {
    const { ctx, driver, session } = pre ?? this.deps.resolve(params);
    await guardAction({ params, resolved: { ctx, driver, session }, method, request: risk ?? { action: "navigate" }, confirmations: this.deps.confirmations, ...(this.deps.audit === undefined ? {} : { audit: this.deps.audit }) });
    await op(driver, session, params);
    const loc = await driver.location(session);
    this.deps.registry.updateLocation(ctx.id, loc);
    this.deps.keepAlive.observeUrl(ctx.id, loc.url);
    return { ok: true, context: ctx.id, url: loc.url, title: loc.title };
  }

  private async inspect(params: Params): Promise<OkResponse> {
    const maxChars = resolveInspectMaxChars(this.deps.env);
    const { ctx, driver, session } = this.deps.resolve(params);
    const state = await driver.inspect(session, maxChars > 0 ? maxChars : Number.MAX_SAFE_INTEGER);
    this.deps.registry.updateLocation(ctx.id, { url: state.url, title: state.title });
    this.deps.keepAlive.observeUrl(ctx.id, state.url);
    const aria = redactText(state.aria);
    assertSnapshotFits(aria, maxChars);
    return inspectResponse(ctx.id, state, aria);
  }

  private async screenshot(params: Params): Promise<OkResponse> {
    const out = optionalString(params, "out");
    const redact = optionalBoolean(params, "redact") ?? true;
    const { ctx, driver, session } = this.deps.resolve(params);
    const path = out !== undefined
      ? assertSafeScreenshotPath(out, this.deps.paths.screenshots)
      : join(this.deps.paths.screenshots, `${ctx.id}-${fileTimestamp(this.deps.now())}.png`);
    assertScreenshotRetentionBoundary(out, path, this.deps.paths.screenshots, optionalBoolean(params, "allowOutside") === true);
    await mkdir(dirname(path), { recursive: true });
    const result = await driver.screenshot(session, path, optionalBoolean(params, "fullPage") ?? false, redact);
    await pruneScreenshots(this.deps.paths.screenshots, this.deps.now(), resolveScreenshotTtlMs(this.deps.env));
    return { ok: true, context: ctx.id, path: result.path, bytes: result.bytes, redacted: redact };
  }

  private async logEntries(params: Params, fetch: EntriesOp): Promise<OkResponse> {
    const since = optionalNonNegativeInteger(params, "since") ?? 0;
    const { ctx, driver, session } = this.deps.resolve(params);
    const entries = await fetch(driver, session, since);
    return {
      ok: true,
      context: ctx.id,
      entries: redactEntries(entries),
      next: entries.at(-1)?.seq ?? since,
      provenance: "untrusted-page",
    };
  }

  private async press(params: Params): Promise<OkResponse> {
    const key = requireString(params, "key");
    const resolved = this.deps.resolve(params);
    await assertSessionAlive(resolved, this.deps.registry, this.deps.keepAlive);
    await guardAction({ params, resolved, method: "press", request: { action: "press", key }, confirmations: this.deps.confirmations, ...(this.deps.audit === undefined ? {} : { audit: this.deps.audit }) });
    const result = await resolved.driver.press(resolved.session, key);
    await refreshLocation(this.deps.registry, resolved.ctx.id, resolved.driver, resolved.session, this.deps.keepAlive);
    assertActionEffect(result);
    return { ok: true, context: resolved.ctx.id, matched: result.matched, ...(result.effect === undefined ? {} : { effect: result.effect }) };
  }

  private async upload(params: Params): Promise<OkResponse> {
    const file = assertSafeUploadPath(requireString(params, "file"), this.deps.env);
    const resolved = this.deps.resolve(params);
    await assertSessionAlive(resolved, this.deps.registry, this.deps.keepAlive);
    const target = requireTarget(params);
    await guardAction({ params, resolved, method: "upload", request: { action: "upload", target, label: describeTarget(target) }, confirmations: this.deps.confirmations, ...(this.deps.audit === undefined ? {} : { audit: this.deps.audit }) });
    const result = await resolved.driver.upload(resolved.session, target, file);
    await refreshLocation(this.deps.registry, resolved.ctx.id, resolved.driver, resolved.session, this.deps.keepAlive);
    assertActionEffect(result);
    return { ok: true, context: resolved.ctx.id, matched: result.matched, ...(result.effect === undefined ? {} : { effect: result.effect }) };
  }

  private async act(params: Params, method: "click" | "type" | "select", op: DriverOp<ActionResult>): Promise<OkResponse> {
    const resolved = this.deps.resolve(params);
    await assertSessionAlive(resolved, this.deps.registry, this.deps.keepAlive);
    const target = requireTarget(params);
    await guardAction({ params, resolved, method, request: { action: method, target, label: describeTarget(target) }, confirmations: this.deps.confirmations, ...(this.deps.audit === undefined ? {} : { audit: this.deps.audit }) });
    const result = await op(resolved.driver, resolved.session, params);
    await refreshLocation(this.deps.registry, resolved.ctx.id, resolved.driver, resolved.session, this.deps.keepAlive);
    recordAction(this.deps.audit, resolved, method, result, target);
    assertActionEffect(result);
    return { ok: true, context: resolved.ctx.id, matched: result.matched, ...(result.effect === undefined ? {} : { effect: result.effect }) };
  }
}
function inspectResponse(context: string, state: Awaited<ReturnType<BrowserDriver["inspect"]>>, aria: string): OkResponse {
  return {
    ok: true,
    context,
    url: redactUrl(state.url),
    title: redactText(state.title),
    aria,
    provenance: state.provenance ?? "untrusted-page",
    frames: (state.frames ?? []).map((frame) => ({ ...frame, url: redactUrl(frame.url), title: redactText(frame.title) })),
    unsupported: state.unsupported ?? [],
  };
}
async function currentUrl({ ctx, driver, session }: Resolved): Promise<string | undefined> {
  const loc = await driver.location(session);
  return loc.url === "" ? ctx.url : loc.url;
}
