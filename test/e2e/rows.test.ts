/**
 * Which row a text belongs to. Pages build their rows in many ways; `--within "Red shirt"` must work
 * the button in that row or none at all, and the answer must say which row that was. Each page runs
 * through both ways of driving one: the code that the extension puts in a tab, and a window that atc opens.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ActionResult, BrowserDriver, BrowserSession, Target } from "../../src/contracts/types.js";
import { isAtcError } from "../../src/contracts/errors.js";
import { createDriver } from "../../src/drivers/index.js";
import { actOp, pageExpression, toActionResult } from "../../src/drivers/page-agent.js";
import { resolveExecutable } from "../../src/drivers/playwright/executables.js";
import { launchContext } from "../../src/drivers/playwright/session.js";

let driver: BrowserDriver;
let session: BrowserSession;
let context: BrowserContext;
let page: Page;

beforeAll(async () => {
  const executablePath = resolveExecutable("chromium", process.env.ATC_CHROMIUM_PATH);
  driver = createDriver("chromium", {
    profilesDir: join(tmpdir(), "atc-rows-unused"),
    ...(executablePath === undefined ? {} : { executablePath }),
    launch: async (...args) => (context = await launchContext(...args)),
  });
  session = await driver.open({ headless: true });
  page = context.pages()[0]!;
});

afterAll(async () => { await driver.close(session); });

const WAYS: Record<string, (target: Target) => Promise<ActionResult>> = {
  "a shared tab": async (target) => toActionResult(JSON.parse(await page.evaluate(pageExpression(actOp("click", target))))),
  "a window that atc opens": (target) => driver.click(session, target),
};

/** An Edit button that remembers whose it is. */
const edit = (whose: string): string => `<button onclick="document.title += '${whose} '">Edit</button>`;
const [RED, BLUE] = [edit("red"), edit("blue")];
const SHADOW = (rows: string): string => `<div id="host"></div><script>host.attachShadow({ mode: "open" }).innerHTML = ${JSON.stringify(rows)}</script>`;

/** Whose button was clicked, and what the answer says: the row it was in, or why there was no click. */
async function click(way: string, html: string, within: string): Promise<{ whose: string; row?: string | undefined; refused?: string }> {
  await page.goto("about:blank");
  await page.setContent(`<title></title>${html}`);
  const answer = await WAYS[way]!({ kind: "role", role: "button", name: "Edit", within }).then(
    ({ control }) => ({ row: control?.row }),
    (error: unknown) => ({ refused: isAtcError(error) ? error.code : String(error) }),
  );
  return { whose: (await page.title()).trim(), ...answer };
}

describe.each(Object.keys(WAYS))("in %s", (way) => {
  it.each([
    ["a table", `<table><tr><td>Red shirt</td><td>${RED}</td></tr><tr><td>Blue shirt</td><td>${BLUE}</td></tr></table>`],
    ["a table with controls in other cells", `<table><tr><td>Red shirt</td><td>Size M <a href="#m">change</a></td><td>or ${RED}</td></tr><tr><td>Blue shirt</td><td>Size S <a href="#s">change</a></td><td>or ${BLUE}</td></tr></table>`],
    ["a text in two cells", `<table><tr><td>Red</td><td>shirt</td><td>${RED}</td></tr><tr><td>Blue</td><td>shirt</td><td>${BLUE}</td></tr></table>`],
    ["a list", `<ul><li>Red shirt ${RED}</li><li>Blue shirt ${BLUE}</li></ul>`],
    ["a list with links as titles", `<ul><li><a href="#r">Red shirt</a> ${RED}</li><li><a href="#b">Blue shirt</a> ${BLUE}</li></ul>`],
    ["a list with columns", `<ul><li><div class="title">Red shirt</div><div class="more">12 left ${RED}</div></li><li><div class="title">Blue shirt</div><div class="more">3 left ${BLUE}</div></li></ul>`],
    ["ARIA rows", `<div role="table"><div role="row"><span role="cell">Red shirt</span><span role="cell">M ${RED}</span></div><div role="row"><span role="cell">Blue shirt</span><span role="cell">S ${BLUE}</span></div></div>`],
    ["cards", `<div class="card"><p>Red shirt</p><p>10 €</p>${RED}</div><div class="card"><p>Blue shirt</p><p>12 €</p>${BLUE}</div>`],
    ["cards without classes", `<div><p>Red shirt</p><p>10 €</p>${RED}</div><div><p>Blue shirt</p><p>12 €</p>${BLUE}</div>`],
    ["rows of boxes with an own box for the buttons", `<div class="row"><div>Red shirt</div><div>${RED}<button>Copy</button></div></div><div class="row"><div>Blue shirt</div><div>${BLUE}<button>Copy</button></div></div>`],
    ["rows wrapped in something without a box", `<div class="card" style="display:contents"><p>Red shirt</p>${RED}</div><div class="card" style="display:contents"><p>Blue shirt</p>${BLUE}</div>`],
    ["titled sections", `<section><h2>Red shirt</h2><p>10 €</p>${RED}</section><section><h2>Blue shirt</h2><p>12 €</p>${BLUE}</section>`],
    ["one titled section", `<section><h2>Red shirt</h2>${RED}</section><div>Something else ${BLUE}</div>`],
    ["a list inside a list", `<ul><li>Shirts <ul><li>Red shirt ${RED}</li><li>Blue shirt ${BLUE}</li></ul></li></ul>`],
    ["rows in a shadow root", SHADOW(`<ul><li>Red shirt ${RED}</li><li>Blue shirt ${BLUE}</li></ul>`)],
    ["the same words in a longer text elsewhere", `<p>Red shirt was saved</p><ul><li>Red shirt ${RED}</li><li>Red shirt XL ${BLUE}</li></ul>`],
    ["a title that is partly bold", `<ul><li>Red <b>shirt</b> ${RED}</li><li>Blue <b>shirt</b> ${BLUE}</li></ul>`],
    ["buttons in a list of their own", `<article>Red shirt <ul><li>${RED}</li><li><button>Copy</button></li></ul></article><article>Blue shirt <ul><li>${BLUE}</li></ul></article>`],
  ])("works the button in the row, and says which row: %s", async (_page, html) => {
    expect(await click(way, html, "Red shirt")).toEqual({ whose: "red", row: expect.stringContaining("Red shirt") });
  });

  it("finds a word in a language that doesn't put spaces between words", async () => {
    expect(await click(way, `<ul><li>经典红色衬衫L ${RED}</li><li>经典蓝色衬衫L ${BLUE}</li></ul>`, "红色衬衫")).toEqual({ whose: "red", row: "经典红色衬衫L" });
  });

  it.each([
    ["a table", `<table><tr><td>Red shirt</td><td></td></tr><tr><td>Blue shirt</td><td>${BLUE}</td></tr></table>`],
    ["a list", `<ul><li>Red shirt</li><li>Blue shirt ${BLUE}</li></ul>`],
    ["a list with links as titles", `<section><div><a href="#r">Red shirt</a></div><div><a href="#b">Blue shirt</a>${BLUE}</div></section>`],
    ["cards", `<div class="card">Red shirt</div><div class="card">Blue shirt ${BLUE}</div>`],
    ["cards without classes", `<div>Red shirt</div><div>Blue shirt ${BLUE}</div>`],
    ["cards in a list item", `<ul><li>Today <div class="card">Red shirt</div><div class="card sold">Blue shirt ${BLUE}</div></li></ul>`],
    ["striped boxes", `<div class="odd">Red shirt</div><div class="even">Blue shirt</div><div class="odd">Green shirt ${BLUE}</div>`],
    ["boxes of different kinds", `<div class="list"><span class="item">Red shirt</span><div class="item">Blue shirt ${BLUE}</div></div>`],
    ["paragraphs", `<p>Red shirt</p><p>Blue shirt ${BLUE}</p>`],
    ["boxes wrapped in something without a box", `<div style="display:contents"><p>Red shirt</p></div><div style="display:contents"><p>Blue shirt</p>${BLUE}</div>`],
    ["a grid without rows, beside other controls", `<div>Sort <button>by name</button></div><div style="display:grid;grid-template-columns:1fr 1fr"><span>Red shirt</span><span></span><span>Blue shirt</span><span>${BLUE}</span></div>`],
    ["a page whose parts look alike", `<div>My shop <a href="#h">Home</a></div><div><h1>Red shirt</h1><div>Blue shirt ${BLUE}</div></div>`],
    ["several headings in one section", `<section><h3>Red shirt</h3><p>sold out</p><h3>Blue shirt</h3><p>${BLUE}</p></section>`],
    ["a text in a section that isn't its title", `<section><p>Red shirt</p><div>Blue shirt ${BLUE}</div></section>`],
    ["text that is hidden", `<ul><li>Blue shirt <span hidden>Red shirt</span> ${BLUE}</li></ul>`],
    ["text that only looks similar", `<ul><li>Infrared shirt ${BLUE}</li></ul>`],
  ])("leaves the others alone when that row has no such button: %s", async (_page, html) => {
    expect(await click(way, html, "Red shirt")).toEqual({ whose: "", refused: "TARGET_NOT_FOUND" });
  });

  it("doesn't take one number for another", async () => {
    expect(await click(way, `<ul><li>Version 1.2.1 ${BLUE}</li><li>Version 1.20 ${BLUE}</li></ul>`, "Version 1.2")).toEqual({ whose: "", refused: "TARGET_NOT_FOUND" });
  });

  it.each([
    ["two rows show the text", `<ul><li>Red shirt ${RED}</li><li>Red shirt ${BLUE}</li></ul>`],
    ["two rows show it, and only one has the button", `<ul><li>Red shirt</li><li>Red shirt ${BLUE}</li></ul>`],
    ["the row has two such buttons", `<ul><li>Red shirt ${RED}${RED}</li><li>Blue shirt ${BLUE}</li></ul>`],
  ])("asks for more when %s", async (_page, html) => {
    expect(await click(way, html, "Red shirt")).toEqual({ whose: "", refused: "AMBIGUOUS_TARGET" });
  });
});
