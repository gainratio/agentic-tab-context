/**
 * Page-level commands on a resolved context: navigation, inspect, actions,
 * screenshots, and console/network reads.
 */
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assertSafeScreenshotPath, assertSafeUploadPath, assertScreenshotRetentionBoundary } from "../contracts/path-policy.js";
import type { Method, OkResponse, Paths } from "../contracts/protocol.js";
import type { ActionResult, BrowserDriver, BrowserSession, TabContext, Target } from "../contracts/types.js";
import { assertActionEffect, recordAction, recordRefusal } from "./action-outcome.js";
import type { AuditTrail } from "./audit.js";
import { type KeepAliveTracker, assertSessionAlive, keepAliveCommand } from "./keepalive.js";
import { assertSnapshotFits, resolveInspectMaxChars, resolveScreenshotTtlMs } from "./limits.js";
import { redactEntries } from "./log-shape.js";
import { type Params, optionalBoolean, optionalNonNegativeInteger, optionalString, requireKey, requireString, requireTarget } from "./params.js";
import { redactText, redactUrl, redactValue } from "./redaction.js";
import type { ContextRegistry } from "./registry.js";
import { fileTimestamp } from "./responses.js";
import { pruneScreenshots } from "./screenshot-retention.js";
import { isRelativeUrl, resolveGotoUrl } from "./url.js";

export interface Resolved {
  ctx: TabContext;
  session: BrowserSession;
  driver: BrowserDriver;
}

export type Handler = (params: Params) => Promise<OkResponse>;
type ActionMethod = "click" | "type" | "select" | "press" | "upload";
type HistoryMethod = "back" | "forward" | "reload";
export type PageMethod = ActionMethod | HistoryMethod | "goto" | "inspect" | "screenshot" | "console" | "network" | "keepalive";
type ActionOp = (driver: BrowserDriver, session: BrowserSession) => Promise<ActionResult>;
type EntriesOp = (driver: BrowserDriver, session: BrowserSession, since: number) => Promise<Array<{ seq: number }>>;

export interface PageDeps {
  registry: ContextRegistry;
  keepAlive: KeepAliveTracker;
  paths: Paths;
  env?: NodeJS.ProcessEnv;
  now: () => Date;
  resolve: (params: Params) => Resolved;
  audit: AuditTrail;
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
      back: (p) => this.history(p, "back"),
      forward: (p) => this.history(p, "forward"),
      reload: (p) => this.history(p, "reload"),
      inspect: (p) => this.inspect(p),
      screenshot: (p) => this.screenshot(p),
      console: (p) => this.logEntries(p, (d, s, since) => d.console(s, since)),
      network: (p) => this.logEntries(p, (d, s, since) => d.network(s, since)),
      keepalive: (p) => keepAliveCommand(this.deps.resolve, this.deps.registry, this.deps.keepAlive, p),
      ...this.actionHandlers(),
    };
  }

  private actionHandlers(): Record<ActionMethod, Handler> {
    return {
      click: (p) => this.onTarget(p, "click", (target) => (d, s) => d.click(s, target)),
      type: (p) => this.onTarget(p, "type", (target) => (d, s) => d.type(s, target, requireString(p, "value"))),
      select: (p) => this.onTarget(p, "select", (target) => (d, s) => d.select(s, target, requireString(p, "value"))),
      upload: (p) => this.onTarget(p, "upload", (target) => (d, s) => d.upload(s, target, assertSafeUploadPath(requireString(p, "file"), this.deps.env))),
      press: (p) => this.act(p, "press", (d, s) => d.press(s, requireKey(p))),
    };
  }

  private async goto(params: Params): Promise<OkResponse> {
    const url = requireString(params, "url");
    const resolved = this.deps.resolve(params);
    const base = isRelativeUrl(url) ? await currentUrl(resolved) : undefined;
    const target = resolveGotoUrl(url, base);
    const res = await this.navigate(resolved, "goto", () => resolved.driver.navigate(resolved.session, target));
    this.deps.keepAlive.recordIntentionalUrl(resolved.ctx.id, typeof res.url === "string" ? res.url : target);
    return res;
  }

  private history(params: Params, method: HistoryMethod): Promise<OkResponse> {
    const resolved = this.deps.resolve(params);
    return this.navigate(resolved, method, () => resolved.driver[method](resolved.session));
  }

  private async navigate(resolved: Resolved, method: string, go: () => Promise<void>): Promise<OkResponse> {
    const { ctx, driver, session } = resolved;
    await recordRefusal(this.deps.audit, resolved, method, go);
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

  private onTarget(params: Params, method: ActionMethod, op: (target: Target) => ActionOp): Promise<OkResponse> {
    const target = requireTarget(params);
    return this.act(params, method, op(target), target);
  }

  private async act(params: Params, method: ActionMethod, op: ActionOp, target?: Target): Promise<OkResponse> {
    const { registry, keepAlive, audit } = this.deps;
    const resolved = this.deps.resolve(params);
    await assertSessionAlive(resolved, registry, keepAlive);
    const result = redactValue(await recordRefusal(audit, resolved, method, () => op(resolved.driver, resolved.session), target));
    await refreshLocation(registry, resolved.ctx.id, resolved.driver, resolved.session, keepAlive);
    recordAction(audit, resolved, method, result, target);
    assertActionEffect(result);
    return { ok: true, context: resolved.ctx.id, ...result };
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
