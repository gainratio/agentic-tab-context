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

export async function findTarget(page: Page, target: Target): Promise<Found> {
  const visible = (await locator(page, target).filter({ visible: true }).elementHandles()) as Found[];
  const matches = target.within === undefined ? visible : await inRow(page, visible, target.within);
  return matches[chooseIndex(target, matches.length)] as Found;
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
  return page.locator(target.selector);
}

/** What the page files put in the page. */
interface PageCode {
  __atcAgent: { control(element: Element): ControlView };
  __atcRows: { inside(agent: unknown, elements: readonly Element[], text: string): { matches?: Element[]; error?: string; message?: string; matched?: number } };
}

/** The element in the same words as in the extension. */
export async function controlView(page: Page, element: Found): Promise<ControlView> {
  await page.evaluate(`${pageSource()}\n;0`);
  return element.evaluate((el) => (globalThis as unknown as PageCode).__atcAgent.control(el));
}

/** The same row rule as in the extension. */
async function inRow(page: Page, elements: readonly Found[], text: string): Promise<Found[]> {
  await page.evaluate(`${pageSource()}\n;0`);
  const { places, error, message, matched } = await page.evaluate(({ elements, text }) => {
    const { __atcAgent, __atcRows } = globalThis as unknown as PageCode;
    const { matches, ...refusal } = __atcRows.inside(__atcAgent, elements, text);
    return { places: matches?.map((element) => elements.indexOf(element)), ...refusal };
  }, { elements, text });
  if (places === undefined) throw new AtcError(toErrorCode(error), String(message), { matched });
  return elements.filter((_element, index) => places.includes(index));
}
