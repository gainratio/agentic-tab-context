/**
 * Risky actions in windows that `atc open` starts. The same page code as in the extension decides
 * what is risky. It runs beside the page, out of reach of the page's own scripts.
 *
 * A visible window asks the person with the browser's own dialog. Only they can answer it: this
 * module never accepts one, and nobody else holds the connection to that browser.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Dialog, type ElementHandle, type Page, selectors } from "playwright-core";
import { AtcError } from "../../contracts/errors.js";
import { ANSWER_TIME_MS } from "../../contracts/extension.js";
import type { OpenOptions } from "../../contracts/types.js";
import { currentNotice } from "../../transport/notices.js";
import { type ActAction, EXTENSION_DIR, pageSource } from "../page-agent.js";
import type { SessionState } from "./session.js";

/** What a window does with a risky action. */
export type RiskRule = "ask" | "refuse" | "allow";

/** A hidden window can't ask, so it refuses. One that also started empty holds nothing of the person's and needs no yes. */
export function riskRule({ profile, headless }: OpenOptions): RiskRule {
  if (!headless) return "ask";
  return profile === undefined ? "allow" : "refuse";
}

/** What is about to happen, in the form that page-agent-risk.js reads. Never a typed value: that can be a secret. */
export type Step =
  | { op: "act"; action: ActAction; value?: string }
  | { op: "press"; key: string }
  | { op: "upload"; files: ReadonlyArray<{ name: string }> }
  | { op: "leave"; to?: string };

/** Finds the element it is used on, unless the step is risky and the rule or the person says no. */
const ENGINE = "atcstep";
const ENGINE_SOURCE = `(() => {
  ${pageSource()}
  ${readFileSync(join(EXTENSION_DIR, "question", "question-words.js"), "utf8")}
  return { queryAll(root, body) {
    const { step, rule } = JSON.parse(body);
    const agent = globalThis.__atcAgent;
    const question = __atcRisk.question(agent, step, step.op === "press" ? agent.focused() : root);
    const yes = question === undefined || (rule === "ask" && confirm(ATCQuestionWords.text({ ...question, title: document.title })));
    return yes ? [root.documentElement ?? root] : [];
  } };
})()`;
await selectors.register(ENGINE, { content: ENGINE_SOURCE }, { contentScript: true });

/**
 * Resolves once `step` may happen on this element, or on the page as a whole; otherwise throws
 * NOT_APPROVED. Says `approved` when the person was asked.
 */
export async function personAllows(state: SessionState, where: ElementHandle<Element> | Page, step: Step): Promise<{ approved?: true }> {
  const passes = async (rule: RiskRule): Promise<boolean> => (await where.$$(`${ENGINE}=${JSON.stringify({ step, rule })}`)).length > 0;
  if (state.riskRule === "allow" || (await passes("refuse"))) return {};
  if (state.riskRule === "refuse") throw new AtcError("NOT_APPROVED", HIDDEN);
  await ask(state, () => passes("ask"));
  return { approved: true };
}

const HIDDEN = "a person has to allow this, and nobody can see a hidden window, so nothing was done; " +
  "open it without --headless, or without --profile so that it starts empty";
const DECLINED = 'the person chose "Cancel", so nothing was done; don\'t ask again unless they want it';
const UNANSWERED = "nobody answered within a minute, so nothing was done";

async function ask({ page }: SessionState, open: () => Promise<boolean>): Promise<void> {
  await page.bringToFront();
  currentNotice()?.("Waiting for you: answer the box in the browser window that atc opened.");
  const { allowed, late } = await answerInTime(page, open);
  if (!allowed) throw new AtcError("NOT_APPROVED", late ? UNANSWERED : DECLINED);
}

/** Leaves the dialog that `open` raises to the person, and closes it as a no when their time is up. */
async function answerInTime(page: Page, open: () => Promise<boolean>): Promise<{ allowed: boolean; late: boolean }> {
  let late = false;
  let timer: NodeJS.Timeout | undefined;
  const leaveToPerson = (dialog: Dialog): void => {
    timer = setTimeout(() => { late = true; void dialog.dismiss().catch(() => undefined); }, ANSWER_TIME_MS);
  };
  page.on("dialog", leaveToPerson);
  try {
    const allowed = await open();
    return { allowed, late };
  } finally {
    clearTimeout(timer);
    page.off("dialog", leaveToPerson);
  }
}

/** Different names and combinations of one key, as page-agent-risk.js knows it: Control+Enter works a button like Enter. */
const SAME_KEY: Readonly<Record<string, string>> = { NumpadEnter: "Enter", "\n": "Enter", "\r": "Enter", Space: " " };
export function plainKey(key: string): string {
  const last = key.split("+").at(-1) ?? key;
  return SAME_KEY[last] ?? last;
}
