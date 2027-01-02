/**
 * Which background program runs, and when: the one of the newest `atc` that was used, and none at all
 * after `atc shutdown` until somebody runs `atc` again. Real processes, and a real browser whose
 * extension would like to start it by itself.
 */
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolvePaths } from "../../src/contracts/paths.js";
import { PACKAGE_VERSION } from "../../src/contracts/version.js";
import { keepStopped } from "../../src/daemon/stopped.js";
import { type Atc, ROOT, cli, eventually } from "../helpers/cli.js";
import { type World, openWorld } from "../helpers/extension-world.js";

/** Longer than the extension takes to notice that the background program is gone and start it again. */
const WATCHED_MS = 8_000;

let folder: string;
/** The real command line, with `atc setup` kept away from the real home folder. */
const atcIn = (home: string): Atc => cli({ ATC_HOME: home, HOME: join(folder, "person") });
beforeAll(() => { folder = mkdtempSync(join(tmpdir(), "atc-re-")); });
afterAll(async () => {
  for (const home of ["a", "b", "c"]) await atcIn(join(folder, home))("shutdown");
  rmSync(folder, { recursive: true, force: true });
});

describe("after an update", () => {
  /** A copy of this package that says it is another version. */
  const atcOf = (version: string, home: string): Atc => {
    const root = join(folder, version);
    for (const part of ["bin", "dist", "extension"]) cpSync(join(ROOT, part), join(root, part), { recursive: true });
    symlinkSync(join(ROOT, "node_modules"), join(root, "node_modules"));
    writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module", version }));
    return cli({ ATC_HOME: join(folder, home) }, join(root, "bin", "atc.js"));
  };
  const running = async (atc: Atc): Promise<{ pid: number; version: string }> =>
    (await atc("doctor")).json.daemon as { pid: number; version: string };
  const alive = (pid: number): boolean => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };

  it("the first command replaces the older background program", async () => {
    const older = await running(atcOf("0.5.9", "a"));
    const atc = atcIn(join(folder, "a"));
    const now = await running(atc);
    expect(older.version).toBe("0.5.9");
    expect(now.version).toBe(PACKAGE_VERSION);
    expect(await eventually(() => Promise.resolve(alive(older.pid)), (still) => !still)).toBe(false);
  });

  it("an older atc uses the newer background program that is running", async () => {
    const newer = atcOf("99.0.0", "b");
    const first = await running(newer);
    expect(await running(atcIn(join(folder, "b")))).toEqual(first);
  });

  it("`atc setup` stops the older one, so that the browser starts the new one", async () => {
    const older = await running(atcOf("0.5.8", "c"));
    expect((await atcIn(join(folder, "c"))("setup")).json).toMatchObject({ ok: true });
    expect(await eventually(() => Promise.resolve(alive(older.pid)), (still) => !still)).toBe(false);
  });
});

describe("after atc shutdown", () => {
  let world: World;
  beforeAll(async () => { world = await openWorld(); });
  afterAll(() => world?.close());

  const connected = async (): Promise<unknown[]> => ((await world.atc("doctor")).json.extension as { connected: unknown[] }).connected;
  const listening = (): Promise<boolean> => new Promise((resolve) => {
    const socket = createConnection(resolvePaths({ ATC_HOME: world.home }).socket);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
  });

  it("nothing starts it again, not even the extension, until the next atc command", async () => {
    expect(await eventually(connected, (list) => list.length === 1)).toHaveLength(1);
    expect((await world.atc("shutdown")).json).toEqual({ ok: true, running: false });
    expect(await eventually(listening, (up) => up, WATCHED_MS)).toBe(false);
    const popup = await world.person.openPopup(await world.context.newPage());
    await popup.waitFor("any atc command starts it again");
    await popup.close();

    expect(await eventually(connected, (list) => list.length === 1)).toHaveLength(1);
  });

  it("one that is started all the same, for example by the browser with an older atc, stops by itself", async () => {
    const env = { ...process.env, ATC_HOME: join(folder, "d") };
    mkdirSync(env.ATC_HOME);
    keepStopped(resolvePaths(env));
    const started = promisify(execFile)(process.execPath, [join(ROOT, "dist", "daemon", "main.js")], { env, timeout: WATCHED_MS, killSignal: "SIGKILL" });
    await expect(started, "it ends before it has to be killed").resolves.toBeDefined();
  });

  it("`atc setup` lets the extension start it again", async () => {
    await world.atc("shutdown");
    expect((await atcIn(world.home)("setup")).json).toMatchObject({ ok: true });
    expect(await eventually(listening, (up) => up)).toBe(true);
  });
});
