/**
 * `atc doctor`: one honest picture of what works right now and what to do next.
 */
import type { OkResponse, Paths } from "../contracts/protocol.js";
import type { LiveTab } from "../contracts/types.js";
import type { ExtensionBridge } from "../drivers/extension/bridge.js";
import { detectInstalledBrowsers } from "../drivers/playwright/executables.js";
import { EXTENSION_PROTOCOL_VERSION } from "../contracts/extension.js";
import { allowedExtensionIds, EXTENSION_DIR, parseExtensionIds } from "../native/install.js";
import { DAEMON_PROTOCOL_VERSION, PACKAGE_VERSION } from "../contracts/version.js";

export interface DoctorInput {
  paths: Paths;
  env: NodeJS.ProcessEnv;
  tabs: readonly LiveTab[];
  openContexts: number;
  current: string | null;
  bridge?: ExtensionBridge;
  platform?: NodeJS.Platform;
}

function nextSteps(input: DoctorInput, extensions: readonly { protocol?: number }[]): string[] {
  const steps: string[] = [];
  const extensionConnected = extensions.length > 0;
  if (extensions.some((extension) => (extension.protocol ?? 1) < EXTENSION_PROTOCOL_VERSION)) steps.push("Update the Agentic Tab Context extension: it is older than this atc, so atc can read shared tabs but not act in them.");
  if (!extensionConnected) {
    steps.push(`Install the browser extension: run \`atc setup\`, then load ${EXTENSION_DIR} via chrome://extensions > Developer mode > Load unpacked.`);
  }
  if ((input.platform ?? process.platform) === "darwin") {
    steps.push("In a Mac browser without the extension (always in Safari), atc can only list tabs. It can't read or use them.");
  }
  if (input.tabs.length === 0) steps.push("No open tabs found. Open the page you want help with, then run `atc tabs`.");
  return steps;
}

export function doctorReport(input: DoctorInput): OkResponse {
  const extensions = input.bridge?.connected() ?? [];
  const allowedIds = allowedExtensionIds(parseExtensionIds(input.env.ATC_EXTENSION_IDS));
  const count = (source: LiveTab["source"]): number => input.tabs.filter((tab) => tab.source === source).length;
  return {
    ok: true,
    daemon: { pid: process.pid, home: input.paths.home, protocol: DAEMON_PROTOCOL_VERSION, version: PACKAGE_VERSION },
    contexts: { open: input.openContexts, current: input.current },
    liveTabs: { extension: count("extension"), macos: count("macos"), managed: count("managed") },
    extension: { connected: extensions, allowedIds },
    managedBrowsers: detectInstalledBrowsers(input.env.ATC_CHROMIUM_PATH),
    nextSteps: nextSteps(input, extensions),
  };
}
