/**
 * Risky actions wait here until the person answers in the popup or the side panel. A click there is
 * the only yes. Nothing that atc, a website or a tab can send counts as an answer.
 */
import { send } from "./native.js";
import { broadcast } from "./pages.js";
import { Refusal } from "./refusal.js";

/** How long the person has to answer; then the answer is no. The same number as in src/contracts/extension.ts. */
const ANSWER_TIME_MS = 60_000;
/** An older atc gives up after a few seconds, so there is no use in asking the person for it. */
const WAITS_SINCE_PROTOCOL = 3;
/** The browser itself opens these two and they belong to no tab. The same page in a tab can't answer. */
const ANSWER_PAGES = ["popup/popup.html", "sidepanel/index.html"];
const REFUSED = {
  declined: 'the person chose "Don\'t allow", so nothing was done; don\'t ask again unless they want it',
  unanswered: "nobody answered within a minute, so nothing was done",
  changed: "the page changed before the person answered, so nothing was done; look at the page again first",
  outdated: "the person has to allow this, and this atc is too old to wait for them, so nothing was done; update it: npm install -g agentic-tab-context",
  busy: "the person is being asked about something in this tab, so nothing else was done there; wait for that answer",
};

/** Questions nobody has answered yet, oldest first. */
const waiting = new Map();
/** Tabs with such a question. Nothing else happens there meanwhile, so the yes is for what the person sees. */
const held = new Set();

/** Run a command. If it stops with a question, ask the person, and run it again only after their yes. */
export async function withApproval(command, run) {
  assertNotHeld(command);
  const first = await run();
  if (!first?.question) return first;
  assertNotHeld(command); // Another command may have got its question in first.
  held.add(command.tabId);
  try {
    return await onlyAfterYes(command, first.question, run);
  } finally {
    held.delete(command.tabId);
  }
}

function assertNotHeld({ tabId, action }) {
  if (held.has(tabId) && action !== "unwatch") throw new Refusal("NOT_APPROVED", REFUSED.busy);
}

async function onlyAfterYes(command, question, run) {
  const verdict = command.protocol >= WAITS_SINCE_PROTOCOL ? await ask(command, question) : "outdated";
  if (verdict !== "allowed") throw new Refusal("NOT_APPROVED", REFUSED[verdict]);
  const second = await run(question.id);
  if (second?.question) throw new Refusal("NOT_APPROVED", REFUSED.changed);
  return { ...second, approved: true };
}

async function ask(command, question) {
  const { title, windowId } = await chrome.tabs.get(command.tabId);
  const id = crypto.randomUUID(); // The answer carries this one: it can't be worked out from the page.
  const verdict = new Promise((resolve) => {
    const timer = setTimeout(() => settle(id, "unanswered"), ANSWER_TIME_MS);
    waiting.set(id, { shown: { ...question, id, title }, timer, resolve });
  });
  send({ type: "asking", id: command.id });
  showCount();
  await openPopup(windowId);
  return verdict;
}

/** The oldest open question, for a page that may answer it. */
export function questionFor(sender) {
  return mayAnswer(sender) ? ([...waiting.values()][0]?.shown ?? null) : null;
}

export function answer({ id, allow }, sender) {
  if (mayAnswer(sender)) settle(id, allow === true ? "allowed" : "declined");
}

function mayAnswer(sender) {
  return sender.tab === undefined && ANSWER_PAGES.some((page) => sender.url === chrome.runtime.getURL(page));
}

function settle(id, verdict) {
  const entry = waiting.get(id);
  if (entry === undefined) return;
  clearTimeout(entry.timer);
  waiting.delete(id);
  showCount();
  entry.resolve(verdict);
}

function showCount() {
  void chrome.action.setBadgeText({ text: waiting.size === 0 ? "" : String(waiting.size) });
  broadcast({ type: "atc:question-changed" });
}

/** Not every browser can do this, and none when it isn't in front. Then the number on the icon is the sign. */
async function openPopup(windowId) {
  try {
    await chrome.windows.update(windowId, { focused: true });
    await chrome.action.openPopup({ windowId });
  } catch {
    // The person clicks the icon; atc tells them to.
  }
}
