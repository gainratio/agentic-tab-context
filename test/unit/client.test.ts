import type { SpawnOptions } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { link, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sendRequest, type SpawnFn } from "../../src/cli/client.js";
import { AtcError } from "../../src/contracts/errors.js";
import { resolvePaths } from "../../src/contracts/paths.js";
import type { Paths, Request, RequestEnvelope, Response } from "../../src/contracts/protocol.js";
import { PACKAGE_VERSION } from "../../src/contracts/version.js";
import { autoStartDaemon } from "../../src/daemon/spawn.js";

type Handler = (envelope: RequestEnvelope, socket: Socket) => void;

let root: string;
let paths: Paths;
const servers: Server[] = [];

function reply(socket: Socket, id: number, response: Response): void {
  socket.write(`${JSON.stringify({ id, response })}\n`);
}

/** Default fake daemon: echoes the request. */
const echo: Handler = (envelope, socket) => reply(socket, envelope.id, { ok: true, echo: envelope.request });

/** Every fake daemon says first who it is: by default the same version as this `atc`. */
async function startServer(onRequest: Handler = echo, identity: object = { pid: 4242, version: PACKAGE_VERSION }): Promise<Server> {
  const handler: Handler = (envelope, socket) =>
    envelope.request.method === "ping" ? reply(socket, envelope.id, { ok: true, ...identity }) : onRequest(envelope, socket);
  await mkdir(paths.home, { recursive: true, mode: 0o700 });
  const server = createServer((socket) => {
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      const newline = buffer.indexOf("\n");
      if (newline === -1) return;
      handler(JSON.parse(buffer.slice(0, newline)) as RequestEnvelope, socket);
      buffer = buffer.slice(newline + 1);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(paths.socket, resolve));
  return server;
}

async function rejection(promise: Promise<unknown>): Promise<AtcError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AtcError);
    return error as AtcError;
  }
  throw new Error("expected the promise to reject");
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "atc-client-"));
  paths = resolvePaths({ ATC_HOME: join(root, "home") });
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  await rm(root, { recursive: true, force: true });
});

describe("sendRequest against a running daemon", () => {
  it("round-trips one request and one response line", async () => {
    await startServer();
    const response = await sendRequest({ method: "goto", params: { url: "/x" } }, paths, {
      spawn: () => {
        throw new Error("must not spawn");
      },
    });
    expect(response).toStrictEqual({ ok: true, echo: { method: "goto", params: { url: "/x" } } });
  });

  it("passes daemon error responses through untouched", async () => {
    await startServer((envelope, socket) =>
      reply(socket, envelope.id, { ok: false, error: "AMBIGUOUS_TARGET", message: "2 matches", matched: 2 }),
    );
    const response = await sendRequest({ method: "click", params: { target: { kind: "text", text: "a" } } }, paths);
    expect(response).toStrictEqual({ ok: false, error: "AMBIGUOUS_TARGET", message: "2 matches", matched: 2 });
  });

  it("times out with TIMEOUT when the daemon never answers", async () => {
    await startServer(() => undefined);
    const error = await rejection(sendRequest({ method: "list", params: {} }, paths, { requestTimeoutMs: 150 }));
    expect(error.code).toBe("TIMEOUT");
  });

  it("passes on a line for the person, and gives the command its full time again", async () => {
    await startServer((envelope, socket) => {
      setTimeout(() => socket.write(`${JSON.stringify({ id: envelope.id, notice: "Waiting for you" })}\n`), 200);
      setTimeout(() => reply(socket, envelope.id, { ok: true, asked: envelope.notices }), 400);
    });
    const heard: string[] = [];
    const response = await sendRequest({ method: "list", params: {} }, paths, { requestTimeoutMs: 300, onNotice: (text) => heard.push(text) });
    expect(response).toStrictEqual({ ok: true, asked: true });
    expect(heard).toEqual(["Waiting for you"]);
  });

  it("reports DAEMON_UNAVAILABLE when the daemon hangs up without answering", async () => {
    await startServer((_envelope, socket) => socket.end());
    const error = await rejection(sendRequest({ method: "list", params: {} }, paths));
    expect(error.code).toBe("DAEMON_UNAVAILABLE");
  });

  it("reports INTERNAL for a malformed or mismatched response", async () => {
    await startServer((envelope, socket) => reply(socket, envelope.id + 1, { ok: true }));
    expect((await rejection(sendRequest({ method: "list", params: {} }, paths))).code).toBe("INTERNAL");
  });

  it("passes on why a request was refused before the daemon could read its number", async () => {
    const refusal = { ok: false, error: "INVALID_ARGUMENT", message: "too long" } as const;
    await startServer((_envelope, socket) => reply(socket, -1, refusal));
    expect(await sendRequest({ method: "list", params: {} }, paths)).toStrictEqual(refusal);
  });

  it("reports INTERNAL for a non-JSON response", async () => {
    await startServer((_envelope, socket) => socket.write("not json\n"));
    expect((await rejection(sendRequest({ method: "list", params: {} }, paths))).code).toBe("INTERNAL");
  });
});

/** A fake daemon that can be told to stop, and what it was asked to do. */
async function stoppable(identity: object): Promise<Request[]> {
  const asked: Request[] = [];
  const server = await startServer(({ id, request }, socket) => {
    asked.push(request);
    reply(socket, id, { ok: true });
    if (request.method === "shutdown") server.close();
  }, identity);
  return asked;
}

describe("a background program from another version", () => {
  const list = { method: "list", params: {} } as const;
  const spawn: SpawnFn = () => {
    setTimeout(() => void startServer(), 10);
    return { unref: () => undefined };
  };

  it.each([
    ["an older one", { pid: 7, version: "0.5.9" }],
    ["one from before they said which version they are", { pid: 7, protocol: 2 }],
  ])("%s is replaced before the command runs", async (_what, identity) => {
    const asked = await stoppable(identity);
    const heard: string[] = [];
    const response = await sendRequest(list, paths, { spawn, onNotice: (text) => heard.push(text) });
    expect(response).toStrictEqual({ ok: true, echo: list });
    expect(asked).toEqual([{ method: "shutdown", params: { pid: 7 } }]);
    expect(heard.join()).toMatch(/share your tabs again/i);
  });

  it("a newer one is used as it is", async () => {
    const asked = await stoppable({ pid: 7, version: "99.0.0" });
    await sendRequest(list, paths, { spawn: () => { throw new Error("must not spawn"); } });
    expect(asked).toEqual([list]);
  });

  it("an older one that doesn't stop is named, and the command doesn't run there", async () => {
    const asked: string[] = [];
    await startServer(({ id, request }, socket) => { asked.push(request.method); reply(socket, id, { ok: true }); }, { pid: 7, version: "0.5.9" });
    const error = await rejection(sendRequest(list, paths, { startTimeoutMs: 300, pollIntervalMs: 50 }));
    expect(error).toMatchObject({ code: "DAEMON_VERSION_MISMATCH", message: expect.stringMatching(/0\.5\.9.*kill 7/) });
    expect(new Set(asked)).toEqual(new Set(["shutdown"]));
  });
});

describe("atc shutdown", () => {
  const shutdown = { method: "shutdown", params: {} } as const;
  let started: number;
  const spawn: SpawnFn = () => ({ unref: () => void (started += 1) });
  beforeEach(() => { started = 0; });

  it("returns when nothing is listening any more", async () => {
    const asked = await stoppable({ pid: 7, version: PACKAGE_VERSION });
    expect(await sendRequest(shutdown, paths)).toStrictEqual({ ok: true, running: false });
    expect(asked).toEqual([shutdown]);
    expect(existsSync(paths.socket)).toBe(false);
  });

  it("keeps the browser from starting it again, until the next command", async () => {
    await autoStartDaemon(paths, { spawn });
    expect(started).toBe(1);
    await sendRequest(shutdown, paths);
    await autoStartDaemon(paths, { spawn });
    expect(started).toBe(1);

    await startServer();
    await sendRequest({ method: "list", params: {} }, paths);
    await autoStartDaemon(paths, { spawn });
    expect(started).toBe(2);
  });

  it("says so when the background program refuses to stop", async () => {
    await startServer((envelope, socket) => reply(socket, envelope.id, { ok: false, error: "UNAUTHORIZED", message: "restart atc" }));
    expect(await sendRequest(shutdown, paths)).toStrictEqual({ ok: false, error: "UNAUTHORIZED", message: "restart atc" });
  });
});

describe("sendRequest auto-start", () => {
  it("spawns the daemon detached with logs appended, waits for ping, then sends the request", async () => {
    const calls: Array<{ command: string; args: readonly string[]; options: SpawnOptions }> = [];
    let unrefs = 0;
    const spawn: SpawnFn = (command, args, options) => {
      calls.push({ command, args, options });
      // Simulate a daemon that takes a moment to bind its socket.
      setTimeout(() => void startServer(), 250);
      return { unref: () => void (unrefs += 1) };
    };
    const env = { ATC_HOME: paths.home, MARKER: "1" };

    const response = await sendRequest({ method: "list", params: {} }, paths, {
      spawn,
      daemonEntry: "/fake/daemon/main.js",
      env,
    });

    expect(response).toStrictEqual({ ok: true, echo: { method: "list", params: {} } });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.command).toBe(process.execPath);
    expect(call?.args).toStrictEqual(["/fake/daemon/main.js"]);
    expect(call?.options.detached).toBe(true);
    expect(call?.options.env).toBe(env);
    const stdio = call?.options.stdio as unknown[];
    expect(stdio[0]).toBe("ignore");
    expect(typeof stdio[1]).toBe("number");
    expect(stdio[2]).toBe(stdio[1]);
    expect(unrefs).toBe(1);
    expect(statSync(paths.home).mode & 0o777).toBe(0o700);
    expect(existsSync(paths.daemonLog)).toBe(true);
  });

  it("defaults the daemon entry to dist/daemon/main.js next to the CLI", async () => {
    let entry = "";
    const spawn: SpawnFn = (_command, args) => {
      entry = args[0] ?? "";
      setTimeout(() => void startServer(), 10);
      return { unref: () => undefined };
    };
    await sendRequest({ method: "list", params: {} }, paths, { spawn });
    expect(entry).toMatch(/[/\\]daemon[/\\]main\.js$/);
  });

  it("fails with DAEMON_UNAVAILABLE when the spawned daemon never comes up", async () => {
    const spawn: SpawnFn = () => ({ unref: () => undefined });
    const started = Date.now();
    const error = await rejection(
      sendRequest({ method: "list", params: {} }, paths, { spawn, startTimeoutMs: 400, pollIntervalMs: 50 }),
    );
    expect(error.code).toBe("DAEMON_UNAVAILABLE");
    expect(error.message).toContain(paths.daemonLog);
    expect(Date.now() - started).toBeGreaterThanOrEqual(400);
  });

  it("returns running:false for shutdown without starting a daemon", async () => {
    let spawned = false;
    const spawn: SpawnFn = () => {
      spawned = true;
      return { unref: () => undefined };
    };
    const response = await sendRequest({ method: "shutdown", params: {} }, paths, { spawn });
    expect(response).toStrictEqual({ ok: true, running: false });
    expect(spawned).toBe(false);
    expect(existsSync(paths.home)).toBe(false);
  });

  it("treats a stale socket file (ECONNREFUSED) as no daemon", async () => {
    const server = await startServer();
    const keep = join(root, "stale.sock");
    await link(paths.socket, keep);
    await new Promise((resolve) => server.close(resolve));
    await rename(keep, paths.socket);
    expect(existsSync(paths.socket)).toBe(true);
    const response = await sendRequest({ method: "shutdown", params: {} }, paths);
    expect(response).toStrictEqual({ ok: true, running: false });
  });
});
