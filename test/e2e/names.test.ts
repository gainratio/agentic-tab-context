/** `--name "Save draft"`: which control that means, and an answer that says which one was really clicked. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type FixtureServer, startFixtureServer } from "../helpers/fixture-server.js";
import { type BothRoutes, ROUTES, type Route, openBothRoutes } from "../helpers/routes.js";

let fixtures: FixtureServer;
let routes: BothRoutes;

beforeAll(async () => {
  fixtures = await startFixtureServer();
  routes = await openBothRoutes(`${fixtures.baseUrl}/names.html?Hello`);
});
afterAll(async () => {
  await routes?.close();
  await fixtures?.close();
});

/** Show a page with these buttons, click by name, and say what atc answered and which buttons the page says were clicked. */
async function click(route: Route, name: string, buttons: readonly string[]): Promise<{ answer: unknown; clicked: string | undefined }> {
  const atc = routes.atc[route];
  await atc("goto", `${fixtures.baseUrl}/names.html?${buttons.map(encodeURIComponent).join("&")}`);
  const { json: answer } = await atc("click", "--role", "button", "--name", name);
  const aria = String((await atc("inspect")).json.aria);
  return { answer, clicked: /- text: (.+;)/.exec(aria)?.[1] };
}

describe.each(ROUTES)("in %s", (route) => {
  it("the button with exactly this name wins over a longer one", async () => {
    const { answer, clicked } = await click(route, "Save draft", ["Save draft changes", "Save draft"]);
    expect(answer).toMatchObject({ ok: true, control: { role: "button", name: "Save draft" } });
    expect(clicked).toBe("Save draft;");
  });

  it("two buttons with exactly this name are refused", async () => {
    const { answer, clicked } = await click(route, "Save draft", ["Save draft", "Save draft"]);
    expect(answer).toMatchObject({ ok: false, error: "AMBIGUOUS_TARGET", matched: 2 });
    expect(clicked).toBeUndefined();
  });
});

describe("a part of a name", () => {
  it("finds the only button that has it in a shared tab, and the answer gives that button's own name", async () => {
    const { answer, clicked } = await click("a shared tab", "save draft", ["Save draft changes", "Print"]);
    expect(answer).toMatchObject({ ok: true, control: { role: "button", name: "Save draft changes" } });
    expect(clicked).toBe("Save draft changes;");
  });

  it.each([
    ["two buttons have it", "save draft", ["Save draft changes", "Save draft and close"], "AMBIGUOUS_TARGET"],
    ["it has fewer than six letters", "draft", ["Save draft changes"], "TARGET_NOT_FOUND"],
  ] as const)("is refused in a shared tab when %s", async (_why, name, buttons, error) => {
    const { answer, clicked } = await click("a shared tab", name, buttons);
    expect(answer).toMatchObject({ ok: false, error });
    expect(clicked).toBeUndefined();
  });

  it("is always refused in a window that atc opens", async () => {
    const { answer, clicked } = await click("a window that atc opens", "save draft", ["Save draft changes"]);
    expect(answer).toMatchObject({ ok: false, error: "TARGET_NOT_FOUND" });
    expect(clicked).toBeUndefined();
  });
});
