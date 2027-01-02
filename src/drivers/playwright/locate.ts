/**
 * Finds the one element that a target means in a window that atc opened.
 *
 * - Names, labels, texts and placeholders match exactly, and only visible elements count.
 * - None, or several without `nth`, is an error. Nothing is ever picked by guessing.
 * - All of it happens on one look at the page, and the element found is the one that gets used.
 */
import type { ElementHandle, Locator, Page } from "playwright-core";
import { AtcError, toErrorCode } from "../../contracts/errors.js";
import type { ControlView, Target } from "../../contracts/types.js";
import { pageSource } from "../page-agent.js";
import { chooseIndex } from "../target.js";

type AriaRole = Parameters<Page["getByRole"]>[0];
type Found = ElementHandle<Element>;
const EXACT = { exact: true } as const;

/** What the page files put in the page. `findTarget` comes first and loads them. */
interface PageCode {
  __atcAgent: { control(element: Element): ControlView };
  __atcRisk: { hit(element: Element): Element };
  __atcRows: { inside(agent: unknown, elements: readonly Element[], text: string): { matches?: Element[]; error?: string; message?: string; matched?: number } };
  __atcSecrets: { refusal(agent: unknown, target: Target): { error: string; message: string } | undefined };
}

export async function findTarget(page: Page, target: Target): Promise<Found> {
  await page.evaluate(`${pageSource()}\n;0`);
  await assertSpellsNoSecret(page, target);
  const visible = (await locator(page, target).filter({ visible: true }).elementHandles()) as Found[];
  const matches = target.within === undefined ? visible : await inRow(page, visible, target.within);
  return matches[chooseIndex(target, matches.length)] as Found;
}

/** For a click, which lands in the middle of an element: another control can be there, and then that is the one it works. */
export async function findClicked(page: Page, target: Target): Promise<Found> {
  const element = await findTarget(page, target);
  await element.scrollIntoViewIfNeeded();
  return (await element.evaluateHandle((el) => (globalThis as unknown as PageCode).__atcRisk.hit(el))) as Found;
}

/** The same rule as in the extension: no selector may be used to guess a password. */
async function assertSpellsNoSecret(page: Page, target: Target): Promise<void> {
  const refusal = await page.evaluate((target) => {
    const { __atcAgent, __atcSecrets } = globalThis as unknown as PageCode;
    return __atcSecrets.refusal(__atcAgent, target);
  }, target);
  if (refusal !== undefined) throw new AtcError(toErrorCode(refusal.error), refusal.message);
}

function locator(page: Page, target: Target): Locator {
  if (target.kind === "role") {
    const role = target.role as AriaRole;
    return target.name === undefined ? page.getByRole(role) : page.getByRole(role, { name: target.name, exact: true });
  }
  if (target.kind === "label") return page.getByLabel(target.label, EXACT);
  if (target.kind === "text") return page.getByText(target.text, EXACT);
  if (target.kind === "placeholder") return page.getByPlaceholder(target.placeholder, EXACT);
  if (target.kind === "testid") return page.getByTestId(target.testid);
  if (target.selector.includes(">>")) throw new AtcError("INVALID_ARGUMENT", "--selector takes one CSS selector, without >>");
  return page.locator(`css=${target.selector}`);
}

/** The element in the same words as in the extension. */
export function controlView(element: Found): Promise<ControlView> {
  return element.evaluate((el) => (globalThis as unknown as PageCode).__atcAgent.control(el));
}

/** The same row rule as in the extension. */
async function inRow(page: Page, elements: readonly Found[], text: string): Promise<Found[]> {
  const { places, error, message, matched } = await page.evaluate(({ elements, text }) => {
    const { __atcAgent, __atcRows } = globalThis as unknown as PageCode;
    const { matches, ...refusal } = __atcRows.inside(__atcAgent, elements, text);
    return { places: matches?.map((element) => elements.indexOf(element)), ...refusal };
  }, { elements, text });
  if (places === undefined) throw new AtcError(toErrorCode(error), String(message), { matched });
  return elements.filter((_element, index) => places.includes(index));
}
