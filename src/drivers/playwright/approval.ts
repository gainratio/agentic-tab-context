/**
 * Risky actions in windows that `atc open` starts. The same page code as in the extension decides
 * what is risky. It runs beside the page, out of reach of the page's own scripts.
 *
 * A visible window asks the person with the browser's own dialog. Only they can answer it: this
 * module never accepts one, and nobody else holds the connection to that browser.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Dialog, type ElementHandle, type Locator, type Page, selectors } from "playwright-core";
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

/** Finds the element it is given, unless the step is risky and the rule or the person says no. */
const ENGINE = "atcstep";
const ENGINE_SOURCE = `(() => {
  ${pageSource()}
  ${readFileSync(join(EXTENSION_DIR, "question", "question-words.js"), "utf8")}
  return { queryAll(element, body) {
    const { step, rule } = JSON.parse(body);
    const agent = globalThis.__atcAgent;
    const question = rule === "allow" ? undefined : __atcRisk.question(agent, step, step.op === "press" ? agent.focused() : element);
    const yes = question === undefined || (rule === "ask" && confirm(ATCQuestionWords.text({ ...question, title: document.title })));
    return yes ? [element] : [];
  } };
})()`;
await selectors.register(ENGINE, { content: ENGINE_SOURCE }, { contentScript: true });

export interface Allowed {
  /** The very element the person was asked about, also if the page has changed since. */
  element: ElementHandle<Element>;
  approved?: true;
}

/** Resolves when `step` may happen on the element that `scope` finds; otherwise throws NOT_APPROVED. */
export async function personAllows(state: SessionState, scope: Locator, step: Step): Promise<Allowed> {
  const find = async (rule: RiskRule): Promise<ElementHandle<Element> | undefined> =>
    (await scope.locator(`${ENGINE}=${JSON.stringify({ step, rule })}`).elementHandles())[0] as ElementHandle<Element> | undefined;
  const harmless = await find(state.riskRule === "allow" ? "allow" : "refuse");
  if (harmless !== undefined) return { element: harmless };
  if (state.riskRule === "refuse") throw new AtcError("NOT_APPROVED", HIDDEN);
  return { element: await ask(state, () => find("ask")), approved: true };
}

const HIDDEN = "a person has to allow this, and nobody can see a hidden window, so nothing was done; " +
  "open it without --headless, or without --profile so that it starts empty";
const DECLINED = 'the person chose "Cancel", so nothing was done; don\'t ask again unless they want it';
const UNANSWERED = "nobody answered within a minute, so nothing was done";

async function ask<T>({ page }: SessionState, open: () => Promise<T | undefined>): Promise<T> {
  await page.bringToFront();
  currentNotice()?.("Waiting for you: answer the box in the browser window that atc opened.");
  const { allowed, late } = await answerInTime(page, open);
  if (allowed === undefined) throw new AtcError("NOT_APPROVED", late ? UNANSWERED : DECLINED);
  return allowed;
}

/** Leaves the dialog that `open` raises to the person, and closes it as a no when their time is up. */
async function answerInTime<T>(page: Page, open: () => Promise<T | undefined>): Promise<{ allowed: T | undefined; late: boolean }> {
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
