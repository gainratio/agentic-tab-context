/**
 * One builder per CLI command: validated positionals and flags -> one daemon Request.
 */
import { resolve } from "node:path";
import { PROFILE_PATTERN } from "../../contracts/patterns.js";
import type { Request } from "../../contracts/protocol.js";
import { KEEPALIVE_MODES, type BindOptions, type BindingFilter, type BrowserName, type KeepAliveMode } from "../../contracts/types.js";
import { definedOnly } from "../../daemon/params.js";
import { type CommandSpec, type FlagName, type Parsed, TARGET_FLAGS, invalid } from "./grammar.js";
import { checkBrowser, checkContextId, contextFlag, intFlag, nonEmpty, parseTarget, positional, requiredPositional, requiredValue } from "./values.js";

function buildOpen(parsed: Parsed): Request {
  const browser = checkBrowser("open", requiredPositional(parsed, 0, "browser"));
  const params: { browser: BrowserName; profile?: string; headless?: boolean; use?: boolean } = { browser };
  const profile = nonEmpty(parsed, "profile");
  if (profile !== undefined) {
    if (!PROFILE_PATTERN.test(profile)) {
      invalid(`open: --profile must match ${PROFILE_PATTERN.source}, got "${profile}"`);
    }
    params.profile = profile;
  }
  if (parsed.booleans.has("headless")) params.headless = true;
  if (parsed.booleans.has("use")) params.use = true;
  return { method: "open", params };
}

/** The text to look for, given either way. */
function queryOf(parsed: Parsed): string | undefined {
  const text = positional(parsed, 0);
  if (text !== undefined && parsed.values.has("query")) invalid(`${parsed.command}: pass the text either positionally or with --query, not both`);
  if (text === "") invalid(`${parsed.command}: the text to look for must not be empty`);
  return text ?? nonEmpty(parsed, "query");
}

/** Shared by `tabs` and `bind`: an optional positional query plus the tab filters. */
function tabFilter(parsed: Parsed): BindOptions {
  const rawBrowser = nonEmpty(parsed, "browser");
  return definedOnly<BindOptions>({
    tab: nonEmpty(parsed, "tab"),
    query: queryOf(parsed),
    url: nonEmpty(parsed, "url"),
    title: nonEmpty(parsed, "title"),
    browser: rawBrowser === undefined ? undefined : checkBrowser(parsed.command, rawBrowser),
    active: parsed.booleans.has("active") ? true : undefined,
    use: parsed.booleans.has("use") ? true : undefined,
  });
}

function buildTabs(parsed: Parsed): Request {
  return { method: "tabs", params: tabFilter(parsed) };
}

function buildBind(parsed: Parsed): Request {
  const base = tabFilter(parsed);
  return { method: "bind", params: parsed.booleans.has("keep-alive") ? { ...base, keepAlive: true } : base };
}

function buildKeepAlive(parsed: Parsed): Request {
  const raw = positional(parsed, 0);
  if (raw !== undefined && !(KEEPALIVE_MODES as readonly string[]).includes(raw)) {
    invalid(`keepalive: mode must be one of ${KEEPALIVE_MODES.join(", ")}, got "${raw}"`);
  }
  const mode = raw as KeepAliveMode | undefined;
  return { method: "keepalive", params: { ...contextFlag(parsed), ...(mode === undefined ? {} : { mode }) } };
}

function buildBindings(parsed: Parsed): Request {
  const browser = nonEmpty(parsed, "browser");
  return {
    method: "bindings",
    params: definedOnly<BindingFilter>({
      query: nonEmpty(parsed, "query"),
      browser: browser === undefined ? undefined : checkBrowser(parsed.command, browser),
    }),
  };
}

function buildClose(parsed: Parsed): Request {
  const id = positional(parsed, 0);
  if (id !== undefined && parsed.values.has("context")) {
    invalid("close: pass the context either positionally or with --context, not both");
  }
  if (id === undefined) return { method: "close", params: contextFlag(parsed) };
  return { method: "close", params: { context: checkContextId("close", "<ctx>", id) } };
}

function buildGoto(parsed: Parsed): Request {
  const url = requiredPositional(parsed, 0, "url");
  return { method: "goto", params: { ...contextFlag(parsed), url } };
}

function buildScreenshot(parsed: Parsed): Request {
  const params: { context?: string; out?: string; fullPage?: boolean; redact?: boolean; allowOutside?: boolean } = contextFlag(parsed);
  const out = nonEmpty(parsed, "out");
  if (out !== undefined) params.out = resolve(out);
  if (parsed.booleans.has("allow-outside")) params.allowOutside = true;
  if (parsed.booleans.has("full-page")) params.fullPage = true;
  if (parsed.booleans.has("redact") && parsed.booleans.has("no-redact")) {
    invalid("screenshot: pass either --redact or --no-redact, not both");
  }
  if (parsed.booleans.has("redact")) params.redact = true;
  if (parsed.booleans.has("no-redact")) params.redact = false;
  return { method: "screenshot", params };
}

function buildLog(method: "console" | "network"): (parsed: Parsed) => Request {
  return (parsed) => {
    const since = intFlag(parsed, "since");
    const params = contextFlag(parsed);
    return { method, params: since === undefined ? params : { ...params, since } };
  };
}

function buildHistory(method: "back" | "forward" | "reload"): (parsed: Parsed) => Request {
  return (parsed) => ({ method, params: contextFlag(parsed) });
}

const PRESS_KEYS =
  /^(?:Enter|Escape|Tab|Space|Backspace|Delete|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/;

function buildPress(parsed: Parsed): Request {
  const raw = requiredPositional(parsed, 0, "key");
  if (!PRESS_KEYS.test(raw)) {
    invalid(`press: unsupported key "${raw}" (use Enter, Escape, Tab, Space, Backspace, Delete, ArrowUp/Down/Left/Right, Home, End, PageUp or PageDown)`);
  }
  return {
    method: "press",
    params: { ...contextFlag(parsed), ...(parsed.booleans.has("each") ? { each: true } : {}), key: raw === "Space" ? " " : raw },
  };
}

function buildFill(method: "type" | "select"): (parsed: Parsed) => Request {
  return (parsed) => {
    const target = parseTarget(parsed);
    return { method, params: { ...contextFlag(parsed), ...(parsed.booleans.has("each") ? { each: true } : {}), target, value: requiredValue(parsed) } };
  };
}

const PAGE: readonly FlagName[] = ["context"];

export const COMMANDS: Readonly<Record<string, CommandSpec>> = {
  open: { positionals: ["browser"], flags: ["profile", "headless", "use"], build: buildOpen },
  tabs: { positionals: ["query?"], flags: ["browser", "query", "active"], build: buildTabs },
  bind: {
    positionals: ["query?"],
    flags: ["query", "url", "title", "browser", "tab", "active", "use", "keep-alive"],
    build: buildBind,
  },
  keepalive: { positionals: ["mode?"], flags: PAGE, build: buildKeepAlive },
  bindings: { positionals: [], flags: ["browser", "query"], build: buildBindings },
  list: { positionals: [], flags: [], build: () => ({ method: "list", params: {} }) },
  use: {
    positionals: ["ctx"],
    flags: [],
    build: (p) => ({ method: "use", params: { context: checkContextId("use", "<ctx>", requiredPositional(p, 0, "ctx")) } }),
  },
  current: { positionals: [], flags: [], build: () => ({ method: "current", params: {} }) },
  close: { positionals: ["ctx?"], flags: PAGE, build: buildClose },
  goto: { positionals: ["url"], flags: PAGE, build: buildGoto },
  back: { positionals: [], flags: PAGE, build: buildHistory("back") },
  forward: { positionals: [], flags: PAGE, build: buildHistory("forward") },
  reload: { positionals: [], flags: PAGE, build: buildHistory("reload") },
  inspect: { positionals: [], flags: PAGE, build: (p) => ({ method: "inspect", params: contextFlag(p) }) },
  screenshot: { positionals: [], flags: [...PAGE, "out", "full-page", "redact", "no-redact", "allow-outside"], build: buildScreenshot },
  console: { positionals: [], flags: [...PAGE, "since"], build: buildLog("console") },
  network: { positionals: [], flags: [...PAGE, "since"], build: buildLog("network") },
  click: {
    positionals: [],
    flags: [...PAGE, ...TARGET_FLAGS, "each"],
    build: (p) => ({ method: "click", params: { ...contextFlag(p), ...(p.booleans.has("each") ? { each: true } : {}), target: parseTarget(p) } }),
  },
  type: { positionals: [], flags: [...PAGE, ...TARGET_FLAGS, "value", "each"], build: buildFill("type") },
  select: { positionals: [], flags: [...PAGE, ...TARGET_FLAGS, "value", "each"], build: buildFill("select") },
  press: { positionals: ["key"], flags: [...PAGE, "each"], build: buildPress },
  upload: {
    positionals: ["file"],
    flags: [...PAGE, ...TARGET_FLAGS],
    build: (p) => ({
      method: "upload",
      params: { ...contextFlag(p), target: parseTarget(p), file: resolve(requiredPositional(p, 0, "file")) },
    }),
  },
  audit: {
    positionals: ["limit?"],
    flags: [],
    build: (p) => {
      const raw = positional(p, 0);
      if (raw === undefined) return { method: "audit", params: {} };
      if (!/^(0|[1-9][0-9]*)$/.test(raw)) invalid("audit: limit must be a non-negative integer");
      return { method: "audit", params: { limit: Number(raw) } };
    },
  },
  doctor: { positionals: [], flags: [], build: () => ({ method: "doctor", params: {} }) },
  status: { positionals: [], flags: [], build: () => ({ method: "doctor", params: {} }) },
  setup: { positionals: [], flags: [], build: () => ({ setup: true }) },
  shutdown: { positionals: [], flags: [], build: () => ({ method: "shutdown", params: {} }) },
};
