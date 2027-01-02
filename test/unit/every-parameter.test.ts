/**
 * Nothing that the command line sends may get lost on the way. Every flag and argument of every
 * command goes through the real parsing on both sides with two different values. What reaches the
 * browser or comes back must differ, and something the background program doesn't know is refused.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseArgs } from "../../src/cli/args.js";
import { COMMANDS } from "../../src/cli/argv/commands.js";
import { FLAG_KINDS, type FlagName, LOCATOR_FLAGS } from "../../src/cli/argv/grammar.js";
import { AtcError } from "../../src/contracts/errors.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import type { Request, Response } from "../../src/contracts/protocol.js";
import type { BrowserSession, LiveTab } from "../../src/contracts/types.js";
import { ContextRegistry } from "../../src/daemon/registry.js";
import { DaemonService } from "../../src/daemon/service.js";
import { FakeDriver, sequenceRandom } from "../helpers/fake-driver.js";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "atc-ep-"));
  for (const name of ["a.txt", "b.txt"]) writeFileSync(join(home, name), name);
});
afterEach(() => { rmSync(home, { recursive: true, force: true }); });

const TABS: readonly LiveTab[] = [
  { tabId: "ext:chrome-0a0a0a0a:1", browser: "chrome", source: "extension", url: "https://alpha.example/", title: "Alpha", active: true },
  { tabId: "ext:edge-0b0b0b0b:2", browser: "edge", source: "extension", url: "https://beta.example/", title: "Beta", active: false },
];

/** Two tabs that the person has open and shared. */
class SharedTabs extends FakeDriver {
  listTabs(): Promise<LiveTab[]> { return Promise.resolve([...TABS]); }
  bindTab(): Promise<BrowserSession> { return this.open({ headless: false }); }
}

/** Everything one request leads to: the answer, what the browser was told, and what is current afterwards. */
async function outcome(request: unknown): Promise<{ response: Response; told: unknown[]; current: string | null }> {
  const extension = new SharedTabs("extension");
  const registry = new ContextRegistry({ statePath: join(home, `state-${Math.random()}.json`), random: sequenceRandom([1, 2, 3, 4]) });
  const drivers: FakeDriver[] = [extension];
  const driverFactory = (name: ConstructorParameters<typeof FakeDriver>[0]): FakeDriver => {
    const driver = new FakeDriver(name);
    drivers.push(driver);
    return driver;
  };
  const service = new DaemonService({
    registry, driverFactory, extensionDriver: extension, paths: resolvePaths({ ATC_HOME: home }), env: {}, now: () => new Date(0),
  });
  for (const { tabId } of TABS) await service.shareFromExtension(tabId);
  await service.handle({ method: "use", params: { context: "ctx_0002" } });
  const before = drivers.flatMap((driver) => driver.calls).length;
  const response = await service.handle(JSON.parse(JSON.stringify(request)) as Request);
  const told = drivers.flatMap((driver) => driver.calls).slice(before);
  return { response, told, current: registry.current };
}

type StringFlag = { [F in FlagName]: (typeof FLAG_KINDS)[F] extends "string" ? F : never }[FlagName];

/** Two values for each flag that takes one. A new flag without an entry here doesn't compile. */
const VALUES: Readonly<Record<StringFlag, readonly [string, string]>> = {
  profile: ["work", "home"], context: ["ctx_0001", "ctx_0002"], out: ["a.png", "b.png"], since: ["1", "2"], value: ["one", "two"],
  role: ["button", "link"], name: ["Save", "Delete"], label: ["Name", "City"], text: ["Yes", "No"], placeholder: ["Name", "City"],
  testid: ["a", "b"], selector: ["#a", "#b"], nth: ["0", "1"], within: ["Red shirt", "Blue shirt"],
  browser: ["chrome", "edge"], query: ["alpha", "beta"], url: ["alpha", "beta"], title: ["Alpha", "Beta"], tab: [TABS[0]!.tabId, TABS[1]!.tabId],
};
const ARGUMENTS: Readonly<Record<string, readonly [string, string]>> = {
  open: ["chromium", "chrome"], tabs: ["alpha", "beta"], bind: ["alpha", "beta"], keepalive: ["on", "off"], use: ["ctx_0001", "ctx_0002"],
  close: ["ctx_0001", "ctx_0002"], goto: ["https://a.example/", "https://b.example/"], press: ["Enter", "Tab"], upload: ["a.txt", "b.txt"], audit: ["1", "2"],
};
/** What a flag is compared with, where leaving it out means the same. */
const OPPOSITE: Partial<Record<FlagName, string>> = { redact: "--no-redact", "no-redact": "--redact" };
/** What else a flag needs to show its effect. */
const COMPANY: Partial<Record<FlagName, readonly string[]>> = { active: ["--browser", "edge"], "allow-outside": ["--out", "elsewhere/a.png"] };
const REQUESTS = Object.entries(COMMANDS).filter(([command]) => command !== "setup");

/** The rest of a complete command line, for a test that is about `flag`. */
function rest(command: string, flag?: FlagName): string[] {
  const { flags, positionals } = COMMANDS[command]!;
  const has = (name: FlagName): boolean => flags.includes(name) && name !== flag;
  const required = positionals[0]?.endsWith("?") === false && flag !== undefined ? [ARGUMENTS[command]![0]] : [];
  const locator = has("role") && !(LOCATOR_FLAGS as readonly string[]).includes(flag ?? "") ? ["--role", "button"] : [];
  return [
    ...required, ...locator, ...(has("value") ? ["--value", "same"] : []),
    ...(has("context") && flag !== "each" && command !== "close" ? ["--context", "ctx_0001"] : []), ...((flag && COMPANY[flag]) ?? []),
  ];
}

/** Paths are resolved against the folder a command runs in, so name them in full. */
const inHome = (arg: string): string => (/^[\w/]+\.(?:txt|png)$/.test(arg) ? join(home, arg === "elsewhere/a.png" ? arg : arg.replace(/(.+\.png)/, "screenshots/$1")) : arg);
const run = async (...argv: string[]): ReturnType<typeof outcome> => outcome(parseArgs(argv.map(inHome)));

describe("every flag reaches the browser or the answer", () => {
  const flags = REQUESTS.flatMap(([command, spec]) => spec.flags.map((flag) => [command, flag] as const));

  it.each(flags)("%s --%s", async (command, flag) => {
    const line = [command, ...rest(command, flag)];
    const [one, other] = FLAG_KINDS[flag] === "string"
      ? VALUES[flag as StringFlag].map((value) => [...line, `--${flag}`, inHome(value)])
      : [[...line, `--${flag}`], [...line, ...(OPPOSITE[flag] ? [OPPOSITE[flag]] : [])]];
    const given = await run(...one!);
    expect(given.response).not.toMatchObject({ error: expect.stringMatching(/INVALID_ARGUMENT|INTERNAL/) });
    expect(given).not.toEqual(await run(...other!));
  });
});

describe("every argument reaches the browser or the answer", () => {
  it.each(REQUESTS.filter(([, { positionals }]) => positionals.length > 0).map(([command]) => command))("%s", async (command) => {
    const [one, other] = ARGUMENTS[command]!.map((value) => [command, value, ...rest(command)]);
    const given = await run(...one!);
    expect(given.response).not.toMatchObject({ error: expect.stringMatching(/INVALID_ARGUMENT|INTERNAL/) });
    expect(given).not.toEqual(await run(...other!));
  });
});

describe("something the background program doesn't know is refused, never dropped", () => {
  const INVALID = { ok: false, error: "INVALID_ARGUMENT" };
  const METHODS = [...new Set(REQUESTS.map(([command]) => command).filter((command) => command !== "status")), "ping"];

  it.each(METHODS)("a parameter of %s", async (method) => {
    const { response, told } = await outcome({ method, params: { hurry: true } });
    expect(response).toMatchObject({ ...INVALID, message: expect.stringContaining('"hurry"') });
    expect(told).toEqual([]);
  });

  it("a parameter of a command for every tab", async () => {
    const { response } = await outcome({ method: "press", params: { key: "Enter", each: true, hurry: true } });
    expect(response).toMatchObject({ ...INVALID, message: expect.stringContaining('"hurry"') });
  });

  /** In a window that atc opened, the browser would press any of these, and nobody would be asked. */
  it.each(["Control+Enter", "Alt+d", "NumpadEnter", "Space", "\n", "#", ""])("a key that atc press doesn't have: %j", async (key) => {
    const { response, told } = await outcome({ method: "press", params: { context: "ctx_0001", key } });
    expect(response).toMatchObject({ ...INVALID, message: expect.stringContaining("key") });
    expect(told).toEqual([]);
  });

  it.each([
    ["a field that no target has", { kind: "role", role: "button", inside: "Red shirt" }, '"inside"'],
    ["a name for something that has no role", { kind: "label", label: "City", name: "Delete" }, '"name"'],
    ["two ways to find it", { kind: "text", text: "Save", label: "City" }, '"label"'],
    ["a way to find it that doesn't exist", { kind: "xpath", xpath: "//button" }, "kind"],
    ["an empty row text", { kind: "role", role: "button", within: "" }, "within"],
    ["an empty name", { kind: "role", role: "button", name: "" }, "name"],
    ["a row that isn't text", { kind: "role", role: "button", within: 7 }, "within"],
  ])("%s", async (_what, target, named) => {
    const { response, told } = await outcome({ method: "click", params: { context: "ctx_0001", target } });
    expect(response).toMatchObject({ ...INVALID, message: expect.stringContaining(named) });
    expect(told).toEqual([]);
  });
});

describe("a command line that can only be half obeyed is refused", () => {
  it.each([
    ["one tab and every tab", ["click", "--role", "button", "--each", "--context", "ctx_0001"], "context"],
    ["two words to look for", ["bind", "alpha", "--query", "beta"], "--query"],
    ["two words to list", ["tabs", "alpha", "--query", "beta"], "--query"],
    ["nothing to look for", ["bind", ""], "empty"],
    ["nothing to list", ["tabs", ""], "empty"],
    ["a saved profile for the person's own browser", ["open", "extension", "--profile", "work"], "profile"],
    ["a hidden window for the person's own browser", ["open", "extension", "--headless"], "headless"],
  ])("%s", async (_what, argv, named) => {
    const refused = run(...argv).then(({ response, told }) => {
      expect(told).toEqual([]);
      if (!response.ok) throw new AtcError(response.error, response.message);
    });
    await expect(refused).rejects.toMatchObject({ code: "INVALID_ARGUMENT", message: expect.stringContaining(named) });
  });

  it("the audit log has as many entries as were asked for", async () => {
    const counted = ["0", "1", "2"].map(async (limit) => (await run("audit", limit)).response);
    expect((await Promise.all(counted)).map((answer) => (answer as unknown as { entries: unknown[] }).entries.length)).toEqual([0, 1, 2]);
  });
});
