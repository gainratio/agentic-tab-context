/**
 * The person at the browser. Playwright can't see an extension's popup or side panel, so this talks
 * to them through the browser's debug protocol and clicks with real, trusted mouse events. It uses
 * nothing that `atc` or an assistant has: only what somebody sitting at the browser could do.
 */
import { writeFileSync } from "node:fs";
import type { BrowserContext, CDPSession, Page, Worker } from "playwright-core";
import { eventually } from "./cli.js";

declare const chrome: { action: { openPopup(): Promise<void> } };

interface Reply {
  result?: { result?: { value?: unknown }; data?: string };
}

/** One open popup or side panel. */
export class Surface {
  private nextId = 0;
  private readonly waiting = new Map<number, (reply: Reply) => void>();

  constructor(
    private readonly cdp: CDPSession,
    private readonly sessionId: string,
  ) {
    cdp.on("Target.receivedMessageFromTarget", (event) => {
      if (event.sessionId !== sessionId) return;
      const reply = JSON.parse(event.message) as Reply & { id?: number };
      if (reply.id === undefined) return;
      this.waiting.get(reply.id)?.(reply);
      this.waiting.delete(reply.id);
    });
    cdp.on("Target.detachedFromTarget", (event) => {
      if (event.sessionId !== sessionId) return;
      for (const giveUp of this.waiting.values()) giveUp({}); // It closed before it could reply.
      this.waiting.clear();
    });
  }

  private async send(method: string, params: Record<string, unknown> = {}): Promise<Reply> {
    const id = ++this.nextId;
    const reply = new Promise<Reply>((resolve) => this.waiting.set(id, resolve));
    await this.cdp.send("Target.sendMessageToTarget", { sessionId: this.sessionId, message: JSON.stringify({ id, method, params }) })
      .catch(() => this.waiting.get(id)?.({})); // It has closed already.
    return reply;
  }

  async evaluate<T>(expression: string): Promise<T> {
    const reply = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return reply.result?.result?.value as T;
  }

  /** Everything the person can read there now. */
  async text(): Promise<string> {
    return (await this.evaluate<string | undefined>("document.body?.innerText")) ?? "";
  }

  async waitFor(text: string): Promise<string> {
    const shown = await eventually(() => this.text(), (value) => value.includes(text));
    if (!shown.includes(text)) throw new Error(`never showed "${text}", only: ${shown}`);
    return shown;
  }

  /** Parts of the open box that the person can't see without scrolling. */
  async outOfSight(): Promise<string[]> {
    return this.evaluate<string[]>(`[...document.querySelector(".question").children].filter((part) => {
      const { top, right, bottom, left } = part.getBoundingClientRect();
      return top < 0 || left < 0 || bottom > innerHeight || right > innerWidth;
    }).map((part) => part.innerText)`);
  }

  /** A real mouse click on the button with this text. */
  async click(label: string): Promise<void> {
    const centre = `(() => {
      const button = [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === ${JSON.stringify(label)} && !b.disabled && b.getClientRects().length > 0);
      if (!button) return null;
      button.scrollIntoView({ block: "center" });
      const box = button.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`;
    const at = await eventually(() => this.evaluate<{ x: number; y: number } | null>(centre), (found) => found !== null);
    if (at === null) throw new Error(`no button "${label}" to click in: ${await this.text()}`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await this.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    }
  }

  async screenshot(path: string): Promise<void> {
    const reply = await this.send("Page.captureScreenshot");
    writeFileSync(path, Buffer.from(reply.result?.data ?? "", "base64"));
  }

  async close(): Promise<void> {
    await this.evaluate("window.close()").catch(() => undefined);
  }
}

export class Person {
  constructor(
    private readonly context: BrowserContext,
    private readonly cdp: CDPSession,
    private readonly worker: Worker,
  ) {}

  /** The open popup or side panel whose address ends with `page`, or null if there is none right now. */
  async surface(page: string): Promise<Surface | null> {
    const targetId = await this.target(page);
    if (targetId === undefined) return null;
    const attached = await this.cdp.send("Target.attachToTarget", { targetId, flatten: false }).catch(() => undefined); // Just closing.
    return attached === undefined ? null : new Surface(this.cdp, attached.sessionId);
  }

  private async target(page: string): Promise<string | undefined> {
    const { targetInfos } = await this.cdp.send("Target.getTargets", { filter: [{}] });
    return targetInfos.find((info) => info.url.endsWith(page) && !this.isTab(info.url))?.targetId;
  }

  private isTab(url: string): boolean {
    return this.context.pages().some((page) => page.url() === url);
  }

  async openPopup(page: Page): Promise<Surface> {
    await page.bringToFront();
    await this.worker.evaluate(() => chrome.action.openPopup());
    return this.waitForSurface("popup/popup.html");
  }

  async waitForSurface(page: string): Promise<Surface> {
    const surface = await eventually(() => this.surface(page), (found) => found !== null);
    if (surface === null) throw new Error(`${page} never opened`);
    return surface;
  }

  /** Share the tab the way a person does: open the popup on it, and click the button and any that follow. */
  async share(page: Page, ...more: string[]): Promise<void> {
    const popup = await this.openPopup(page);
    for (const label of ["Let my assistant use this tab", ...more]) await popup.click(label);
    await popup.waitFor("Your assistant can now use this tab");
    await popup.close();
    await eventually(() => this.target("popup/popup.html"), (left) => left === undefined);
  }

  /** The box that asks the person, in the popup that the extension opened by itself. The popup of an answered question may still be closing. */
  async asked(): Promise<Surface> {
    const asking = async (): Promise<Surface | null> => {
      const popup = await this.surface("popup/popup.html");
      return (await popup?.text())?.includes("Allow once") ? popup : null;
    };
    const popup = await eventually(asking, (found) => found !== null);
    if (popup === null) throw new Error("the extension never asked");
    return popup;
  }
}
