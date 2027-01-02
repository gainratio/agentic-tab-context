/**
 * Runs the shared page agent (page-agent.js) inside a tab. Inspect and actions
 * run in the extension's isolated world, where page scripts cannot tamper with
 * them; console/network capture must run in the page's own world to see its calls.
 */
import { PAGE_FILES } from "./page-files.js";
import { sharedTabs } from "./shared.js";

const PAGE_WORLD_OPS = new Set(["watch", "unwatch", "logs"]);
/** Every frame looks after its own fields. */
const EVERY_FRAME_OPS = new Set(["mask", "unmask"]);
const pageTails = new Map();

/** `allowed` is the id of the question the person said yes to. */
export function runPageOp(tabId, op, allowed) {
  const result = (pageTails.get(tabId) || Promise.resolve()).then(() => executePageOp(tabId, op, allowed));
  const tail = result.catch(() => undefined);
  pageTails.set(tabId, tail);
  void tail.then(() => { if (pageTails.get(tabId) === tail) pageTails.delete(tabId); });
  return result;
}

async function executePageOp(tabId, op, allowed) {
  if (op.op === "watch" && !(await sharedTabs()).has(tabId)) return { ok: true };
  const world = PAGE_WORLD_OPS.has(op.op) ? "MAIN" : "ISOLATED";
  const where = { target: { tabId, allFrames: EVERY_FRAME_OPS.has(op.op) }, world, injectImmediately: true };
  await chrome.scripting.executeScript({ ...where, files: PAGE_FILES });
  const frames = await chrome.scripting.executeScript({ ...where, func: invokeAgent, args: [op, allowed ?? null] });
  const failed = frames.find(({ result }) => result?.atcPageError);
  if (failed) throw new Error(failed.result.atcPageError);
  const result = frames[0]?.result;
  if (result?.question && world === "MAIN") throw new Error("the page tried to ask the person something in atc's name");
  return result;
}

/** The browser's own page about a site that can't be reached. No script can run there, and it holds nothing. */
export function isErrorPage(error) {
  return /showing error page/i.test(String(error));
}

function invokeAgent(op, allowed) {
  try {
    globalThis.__atcWatch.checkUpgrade(globalThis.__atcAgent);
    return globalThis.__atcAgent.run(op, allowed);
  } catch (error) {
    return { atcPageError: error instanceof Error ? error.message : String(error) };
  }
}
