/**
 * MV2/MV3 manifest parity: the unpacked extension and the Chrome Web Store
 * package must expose the same MV3 surface, retain the Firefox-compatible
 * background fallback fields, and never regress to MV2-only declarations or
 * broad installation-time host access.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readZipEntries } from "../../scripts/pack-store.mjs";

const ROOT = join(import.meta.dirname, "..", "..");
interface Manifest {
  manifest_version: number;
  version: string;
  key?: string;
  permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  background?: { service_worker?: string; scripts?: string[]; page?: string };
  side_panel?: { default_path?: string };
  browser_specific_settings?: { gecko?: { id?: string } };
  browser_action?: unknown;
  page_action?: unknown;
  web_accessible_resources?: unknown;
}
const source = JSON.parse(readFileSync(join(ROOT, "extension", "manifest.json"), "utf8")) as Manifest;
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
const plugin = JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "plugin.json"), "utf8")) as { version: string };

function storeManifest(): Manifest {
  const zip = readFileSync(join(ROOT, "store", `agentic-tab-context-${source.version}.zip`));
  return JSON.parse(readZipEntries(zip).get("manifest.json")!.toString("utf8")) as Manifest;
}

describe("MV2/MV3 manifest parity", () => {
  it("uses Manifest V3 without MV2-only declarations, while keeping Firefox-compatible background fields", () => {
    expect(source.manifest_version).toBe(3);
    expect(source.browser_action).toBeUndefined();
    expect(source.page_action).toBeUndefined();
    expect(source.background?.page).toBeUndefined();
    expect(source.background?.service_worker).toBe("service-worker.js");
    expect(source.background?.scripts).toEqual(["service-worker.js"]);
    expect(source.side_panel?.default_path).toBe("sidepanel/index.html");
    expect(source.browser_specific_settings?.gecko?.id).toBe("agentic-tab-context@gainratio");
    if (source.web_accessible_resources !== undefined) {
      expect(Array.isArray(source.web_accessible_resources)).toBe(true);
      expect((source.web_accessible_resources as unknown[]).every((entry) => typeof entry === "object")).toBe(true);
    }
  });

  it("installs with no host access and keeps site access optional and per-origin", () => {
    expect(source.host_permissions).toBeUndefined();
    expect(source.optional_host_permissions).toEqual(["<all_urls>"]);
    for (const permission of source.permissions ?? []) {
      expect(permission).not.toMatch(/^(<all_urls>|https?:\/\/)/);
    }
    expect(source.permissions).toEqual(expect.arrayContaining(["tabs", "scripting", "nativeMessaging", "storage", "alarms", "sidePanel"]));
  });

  it("keeps the Chrome Web Store package manifest identical except for the unpacked development key", () => {
    const packaged = storeManifest();
    expect(packaged).toEqual({ ...source, key: undefined });
    expect(packaged.manifest_version).toBe(3);
    expect(packaged.optional_host_permissions).toEqual(source.optional_host_permissions);
    expect(packaged.permissions).toEqual(source.permissions);
  });

  it("keeps package, manifest, plugin, and store versions in sync", () => {
    expect(source.version).toBe(pkg.version);
    expect(plugin.version).toBe(pkg.version);
    expect(storeManifest().version).toBe(pkg.version);
  });
});
