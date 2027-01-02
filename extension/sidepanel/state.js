/**
 * Which sites are sensitive, for the popup, the side panel and the worker. Mirrors
 * src/daemon/sensitive.ts and docs/ATC-UX-SPEC.md §8; keep both lists in sync.
 *
 * This file is a classic script on purpose: the panel runs from extension pages
 * and the e2e tests load it directly from file://.
 */
globalThis.ATCState = globalThis.ATCState || {};

const SENSITIVE_DOMAIN_GROUPS = [
  { category: "Mail", domains: ["gmail.com", "mail.google.com", "outlook.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "proton.me", "protonmail.com", "protonmail.ch", "fastmail.com", "mail.yahoo.com"] },
  { category: "Banking", domains: ["chase.com", "bankofamerica.com", "wellsfargo.com", "citi.com", "citibank.com", "capitalone.com", "americanexpress.com", "paypal.com", "venmo.com", "wise.com", "coinbase.com", "dashboard.stripe.com"] },
  { category: "Health", domains: ["mychart.com", "mychart.org"] },
  { category: "Passwords", domains: ["1password.com", "lastpass.com", "bitwarden.com", "dashlane.com", "keepersecurity.com"] },
  { category: "Web Store", domains: ["chromewebstore.google.com", "addons.mozilla.org"] },
];
/** Hostname fragments that name a sensitive category on any domain (e.g. mychart.example.org). */
const SENSITIVE_HOST_FRAGMENTS = [
  { category: "Banking", fragment: "bank" },
  { category: "Health", fragment: "mychart" },
];
/** Path-scoped rules for sites that are only sensitive in their account/payment surface. */
const SENSITIVE_PATHS = [
  { category: "Banking", host: "stripe.com", prefix: "/dashboard" },
  { category: "Banking", host: "stripe.com", prefix: "/payments" },
  { category: "Web Store", host: "chrome.google.com", prefix: "/webstore" },
  { category: "Web Store", host: "microsoftedge.microsoft.com", prefix: "/addons" },
];
const SENSITIVE_DOMAINS = SENSITIVE_DOMAIN_GROUPS.flatMap((group) =>
  group.domains.map((domain) => ({ domain, category: group.category })),
);

function classifierInput(url) {
  return typeof url === "string" ? url.trim() : "";
}
function classifyHost(hostname) {
  return String(hostname || "").toLowerCase().replace(/\.+$/, "");
}
function matchesDomain(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}
function matchesPath(path, prefix) {
  return path === prefix || path.startsWith(`${prefix}/`);
}
function isHttpProtocol(protocol) {
  return protocol === "http:" || protocol === "https:";
}
function isExtensionProtocol(protocol) {
  return protocol === "chrome-extension:" || protocol === "moz-extension:";
}
function parseUrl(url) {
  try {
    return new URL(url.trim());
  } catch {
    return null;
  }
}
function isAboutBlank(input) {
  return input.toLowerCase() === "about:blank";
}
/** The rule that makes a page sensitive. `site` is how far one yes reaches: a listed domain with its subdomains, or just this host. */
function sensitiveRule(host, pathname) {
  const fragment = SENSITIVE_HOST_FRAGMENTS.find((rule) => host.includes(rule.fragment));
  if (fragment !== undefined) return { category: fragment.category, site: host };
  const listed = SENSITIVE_DOMAINS.find((rule) => matchesDomain(host, rule.domain));
  if (listed !== undefined) return { category: listed.category, site: listed.domain };
  const path = pathname.toLowerCase();
  const scoped = SENSITIVE_PATHS.find((rule) => matchesDomain(host, rule.host) && matchesPath(path, rule.prefix));
  return scoped && { category: scoped.category, site: scoped.host };
}
function isSensitiveUrl(url) {
  const input = classifierInput(url);
  if (input === "" || isAboutBlank(input)) return false;
  const parsed = parseUrl(input);
  if (parsed === null) return true;
  if (!isHttpProtocol(parsed.protocol.toLowerCase())) return true;
  const host = classifyHost(parsed.hostname);
  return host === "" || sensitiveRule(host, parsed.pathname) !== undefined;
}
function isSupportedUrl(url) {
  const parsed = parseUrl(classifierInput(url));
  return parsed !== null && isHttpProtocol(parsed.protocol);
}
const UNREADABLE = { category: "Restricted page", site: "unreadable" };
function sensitiveKind(url) {
  const parsed = parseUrl(classifierInput(url));
  if (parsed === null) return UNREADABLE;
  if (parsed.protocol === "file:") return { category: "Local file", site: parsed.protocol };
  if (!isHttpProtocol(parsed.protocol)) return { category: "Browser page", site: parsed.protocol };
  return sensitiveRule(classifyHost(parsed.hostname), parsed.pathname) ?? UNREADABLE;
}
function classifyUrl(url) {
  const supported = isSupportedUrl(url);
  const sensitive = isSensitiveUrl(url);
  return { sensitive, supported, unsupported: !supported, ...(sensitive ? sensitiveKind(url) : { category: null, site: "" }) };
}
function hostOfParsed(parsed) {
  if (isHttpProtocol(parsed.protocol)) return classifyHost(parsed.hostname).replace(/^www\./, "");
  if (parsed.protocol === "file:") return "Local file";
  if (isExtensionProtocol(parsed.protocol)) return "Extension page";
  const name = parsed.hostname || parsed.pathname.replace(/^\/+/, "");
  return name === "" ? parsed.protocol.replace(/:$/, "") : `${parsed.protocol}//${name}`;
}
function hostOf(url) {
  const input = classifierInput(url);
  if (input === "") return "";
  if (isAboutBlank(input)) return "about:blank";
  const parsed = parseUrl(input);
  return parsed === null ? "" : hostOfParsed(parsed);
}

Object.assign(ATCState, {
  SENSITIVE_DOMAINS,
  SENSITIVE_HOST_FRAGMENTS,
  SENSITIVE_PATHS,
  classifyUrl,
  isSensitiveUrl,
  isSupportedUrl,
  hostOf,
});
