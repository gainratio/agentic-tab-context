/**
 * Browsers on a Mac without the extension. atc asks macOS for their open tabs and can do nothing
 * else with them: there is no icon to click, so the person has no way to share one.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AtcError } from "../contracts/errors.js";
import type { BrowserName, LiveTab } from "../contracts/types.js";

const execFileAsync = promisify(execFile);
/** A browser that is busy answers late; a list without its tabs is better than a command that hangs. */
const OSASCRIPT_TIMEOUT_MS = 5_000;

/** macOS application name for each browser label. */
const APP_BY_BROWSER: Readonly<Partial<Record<BrowserName, string>>> = {
  chrome: "Google Chrome",
  brave: "Brave Browser",
  edge: "Microsoft Edge",
  chromium: "Chromium",
  safari: "Safari",
};

/** Lists every tab of every running supported browser. Read-only; triggers no permission prompt. */
const LIST_SCRIPT = `
    const out = [];
    for (const [browser, appName] of Object.entries(${JSON.stringify(APP_BY_BROWSER)})) {
      try {
        const app = Application(appName);
        if (!app.running()) continue;
        const safari = appName === "Safari";
        app.windows().forEach((w, wi) => {
          const activeIndex = safari ? w.currentTab.index() : w.activeTabIndex();
          w.tabs().forEach((t, ti) => out.push({
            tabId: "macos:" + browser + ":" + (safari ? (wi + 1) + ":" + (ti + 1) : String(t.id())),
            browser, source: "macos", url: t.url() || "", title: (safari ? t.name() : t.title()) || "",
            active: wi === 0 && ti + 1 === activeIndex,
          }));
        });
      } catch (e) {}
    }
    JSON.stringify(out);`;

async function osascript(script: string): Promise<string> {
  if (process.platform !== "darwin") return "[]";
  const { stdout } = await execFileAsync("osascript", ["-l", "JavaScript", "-e", script], { timeout: OSASCRIPT_TIMEOUT_MS });
  return stdout.trim();
}

export async function listMacosTabs(run: (script: string) => Promise<string> = osascript): Promise<LiveTab[]> {
  try {
    return JSON.parse(await run(LIST_SCRIPT)) as LiveTab[];
  } catch {
    return [];
  }
}

const ADD_EXTENSION =
  'Add the extension to that browser: run `atc setup`, then follow `atc doctor`. After that, open the tab, click the Tab Context icon and choose "Let my assistant use this tab".';
const SAFARI_HAS_NONE = "There is no extension for Safari. Open the page in Chrome, Brave, Edge or Firefox with the extension, or use `atc open webkit`.";

export function macosTabRefusal({ browser, tabId }: LiveTab): AtcError {
  const why = "Without the browser extension atc can only list this tab. It no longer reads or clicks in it, because you have no way to share the tab first.";
  return new AtcError("UNSUPPORTED_ACTION", `${why} ${browser === "safari" ? SAFARI_HAS_NONE : ADD_EXTENSION}`, { tabId });
}
