/**
 * Live tab discovery, filtering, and deterministic selection for `tabs` and `bind`.
 */
import { AtcError } from "../contracts/errors.js";
import type { BindOptions, BrowserDriver, BrowserName, LiveTab } from "../contracts/types.js";
import type { ContextRegistry } from "./registry.js";

export interface TabCollectorDeps {
  registry: ContextRegistry;
  drivers: ReadonlyMap<BrowserName, BrowserDriver>;
  extensionDriver?: BrowserDriver;
  macosTabs?: () => Promise<LiveTab[]>;
}

export async function collectAllTabs(deps: TabCollectorDeps): Promise<LiveTab[]> {
  const extTabs = (await deps.extensionDriver?.listTabs?.().catch(() => [])) ?? [];
  const extBrowsers = new Set(extTabs.map((t) => t.browser));
  const managedTabs = await collectManagedTabs(deps);
  const macosTabs = ((await deps.macosTabs?.()) ?? []).filter((t) => !extBrowsers.has(t.browser));
  return attachContextIds(deps.registry, [...extTabs, ...managedTabs, ...macosTabs]);
}

async function collectManagedTabs(deps: TabCollectorDeps): Promise<LiveTab[]> {
  const unique = [...new Set(deps.drivers.values())].filter(
    (driver) => driver !== deps.extensionDriver && driver.name !== "extension" && driver.listTabs !== undefined,
  );
  const listed = (await Promise.all(unique.map((driver) => driver.listTabs?.().catch(() => []) ?? []))).flat();
  return listed.length > 0 ? listed : registryManagedTabs(deps.registry);
}

/** `open extension` means the tab in front. Two browsers with the extension each have one. */
export async function extensionTabToOpen(driver: BrowserDriver | undefined): Promise<LiveTab> {
  if (driver === undefined) throw new AtcError("UNSUPPORTED_BROWSER", "browser extension support is unavailable");
  const inFront = ((await driver.listTabs?.()) ?? []).filter((tab) => tab.active);
  if (inFront.length === 0) {
    throw new AtcError("TARGET_NOT_FOUND", "no active tab is available in the browser extension; select a tab, then run `atc bind --tab <id>`");
  }
  return selectTabToBind(inFront, {});
}

/** Fallback when no managed driver can list pages: describe open managed contexts from the registry. */
function registryManagedTabs(registry: ContextRegistry): LiveTab[] {
  const managed = registry.list().filter((ctx) => ctx.status === "open" && ctx.source !== "extension" && ctx.source !== "macos");
  return managed.map((ctx) => ({
    tabId: ctx.tabId ?? `managed:${ctx.browser}:${ctx.id}:0`,
    browser: ctx.browser,
    source: "managed",
    url: ctx.url ?? "about:blank",
    title: ctx.title ?? "",
    active: registry.current === ctx.id,
    context: ctx.id,
  }));
}

function attachContextIds(registry: ContextRegistry, tabs: LiveTab[]): LiveTab[] {
  const open = registry.list().filter((c) => c.status === "open");
  return tabs.map((tab) => {
    if (tab.context !== undefined) return tab;
    const match = open.find((c) => c.tabId === tab.tabId && c.browser === tab.browser && c.source === tab.source);
    return match === undefined ? tab : { ...tab, context: match.id };
  });
}

export function filterTabs(tabs: readonly LiveTab[], filter: BindOptions): LiveTab[] {
  return tabs.filter((tab) => matchesFilter(tab, filter));
}

function matchesFilter(tab: LiveTab, filter: BindOptions): boolean {
  if (filter.tab !== undefined && tab.tabId !== filter.tab) return false;
  if (filter.browser !== undefined && tab.browser !== filter.browser) return false;
  if (filter.active === true && !tab.active) return false;
  if (filter.url !== undefined && !includesIgnoreCase(tab.url, filter.url)) return false;
  if (filter.title !== undefined && !includesIgnoreCase(tab.title, filter.title)) return false;
  if (filter.query !== undefined) {
    const q = filter.query;
    if (!includesIgnoreCase(tab.url, q) && !includesIgnoreCase(tab.title, q)) return false;
  }
  return true;
}

function includesIgnoreCase(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

/**
 * Deterministic selection for `bind`:
 * 1. Exact 1 filtered candidate => pick it.
 * 2. With text to look for: the only candidate whose URL or title is exactly that.
 * 3. Without any text: the only active tab (preferring extension > managed > macos).
 * 4. Otherwise fail with AMBIGUOUS_TARGET and return `candidates` so the caller never guesses.
 */
export function selectTabToBind(tabs: readonly LiveTab[], filter: BindOptions): LiveTab {
  const candidates = filterTabs(tabs, filter);
  const [first, ...more] = candidates;
  if (first === undefined) throw new AtcError("TARGET_NOT_FOUND", "No open browser tab matches the requested filter", { matched: 0 });
  if (more.length === 0) return first;
  const text = filter.query ?? filter.url ?? filter.title;
  const chosen = text === undefined ? pickUniqueActiveMatch(candidates) : pickUniqueExactMatch(candidates, text);
  if (chosen !== undefined) return chosen;
  throw new AtcError(
    "AMBIGUOUS_TARGET",
    `${candidates.length} open browser tabs match; pass --tab <tabId> (from 'atc tabs') to pick one`,
    { matched: candidates.length, candidates },
  );
}

function pickUniqueExactMatch(candidates: readonly LiveTab[], text: string): LiveTab | undefined {
  const needle = text.toLowerCase();
  const exact = candidates.filter((t) => t.url.toLowerCase() === needle || t.title.toLowerCase() === needle);
  return exact.length === 1 ? exact[0] : undefined;
}

function pickUniqueActiveMatch(candidates: readonly LiveTab[]): LiveTab | undefined {
  const active = candidates.filter((t) => t.active);
  if (active.length === 1) return active[0];
  for (const source of ["extension", "managed", "macos"] as const) {
    const bySource = active.filter((t) => t.source === source);
    if (bySource.length === 1) return bySource[0];
  }
  return undefined;
}
