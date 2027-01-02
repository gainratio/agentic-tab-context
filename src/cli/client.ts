/**
 * CLI side of the daemon protocol: one NDJSON request line out, one response line back, over the
 * Unix socket at `paths.socket`. Before a command it starts the daemon if none is listening. A
 * daemon from an older version is replaced: it would still have the mistakes that an update fixed.
 */
import { readToken } from "../contracts/auth.js";
import { AtcError } from "../contracts/errors.js";
import type { OkResponse, Paths, Request, Response } from "../contracts/protocol.js";
import { PACKAGE_VERSION } from "../contracts/version.js";
import { DEFAULT_DAEMON_ENTRY, type SpawnDaemonOptions, type SpawnFn, type SpawnedProcess, spawnDaemon } from "../daemon/spawn.js";
import { allowStart, keepStopped } from "../daemon/stopped.js";
import type { Notice } from "../transport/notices.js";
import { type ExchangeOptions, NoDaemon, exchange } from "./exchange.js";

export { DEFAULT_DAEMON_ENTRY, type SpawnFn, type SpawnedProcess };

export interface ClientOptions extends SpawnDaemonOptions {
  requestTimeoutMs?: number;
  /** How long the daemon may take to start, or to stop. */
  startTimeoutMs?: number;
  pollIntervalMs?: number;
  onNotice?: Notice;
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
export const DEFAULT_START_TIMEOUT_MS = 10_000;
export const DEFAULT_POLL_INTERVAL_MS = 100;
const PING_TIMEOUT_MS = 2_000;
const PING: Request = { method: "ping", params: {} };
const REPLACED = "atc was updated, so its background program was replaced. Share your tabs again. Windows that atc had opened are closed.";

/** What the daemon said, or the error if it said nothing. `NoDaemon` means that none is listening. */
type Answer = Response | Error;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function authOf(paths: Paths): { auth?: string } {
  const auth = readToken(paths);
  return auth === undefined ? {} : { auth };
}

function ask(paths: Paths, request: Request): Promise<Answer> {
  return exchange(paths.socket, request, { timeoutMs: PING_TIMEOUT_MS, ...authOf(paths) }).catch((error: Error) => error);
}

/** A daemon from before 0.6.0 doesn't say which version it is. */
function isOlder(answer: Answer): answer is OkResponse {
  return !(answer instanceof Error) && answer.ok && String(answer.version ?? "").localeCompare(PACKAGE_VERSION, "en", { numeric: true }) < 0;
}

/** Ping until the answer is the one that is waited for. */
async function poll(paths: Paths, options: ClientOptions, done: (answer: Answer) => boolean | Promise<boolean>): Promise<void> {
  const { startTimeoutMs = DEFAULT_START_TIMEOUT_MS, pollIntervalMs = DEFAULT_POLL_INTERVAL_MS } = options;
  const deadline = Date.now() + startTimeoutMs;
  for (let answer = await ask(paths, PING); !(await done(answer)); answer = await ask(paths, PING)) {
    if (Date.now() >= deadline) throw gaveUp(answer, paths, startTimeoutMs);
    await delay(pollIntervalMs);
  }
}

function gaveUp(answer: Answer, { daemonLog: log }: Paths, waitedMs: number): AtcError {
  if (isOlder(answer)) {
    const { pid, version = "before 0.6.0" } = answer;
    return new AtcError("DAEMON_VERSION_MISMATCH", `the daemon of an older atc (${String(version)}) is still running and didn't stop; end it with: kill ${String(pid)}`, { pid, log });
  }
  const last = answer instanceof Error ? answer.message : "still running";
  return new AtcError("DAEMON_UNAVAILABLE", `gave up waiting for the daemon after ${waitedMs} ms (${last}); see ${log}`, { log });
}

/** After an update: the browser may start the daemon, and one from an older version makes room. */
export async function makeRoom(paths: Paths, options: ClientOptions = {}): Promise<void> {
  allowStart(paths);
  const older = await ask(paths, PING);
  if (!isOlder(older)) return;
  // Named by its pid, so that two commands at once can't stop the new one. The next ping shows whether it worked.
  await ask(paths, { method: "shutdown", params: typeof older.pid === "number" ? { pid: older.pid } : {} });
  await poll(paths, options, (answer) => !isOlder(answer));
  options.onNotice?.(REPLACED);
}

async function ensureDaemon(paths: Paths, options: ClientOptions): Promise<void> {
  await makeRoom(paths, options);
  let spawned = false;
  await poll(paths, options, async (answer) => {
    if (answer instanceof NoDaemon && !spawned) {
      spawned = true;
      await spawnDaemon(paths, options);
    }
    return !(answer instanceof Error) && !isOlder(answer);
  });
}

/** Done when nothing is listening any more. Only the next command starts the daemon again, never the browser. */
async function shutDown(request: Request, paths: Paths, options: ClientOptions): Promise<Response> {
  keepStopped(paths);
  const answer = await ask(paths, request);
  if (!(answer instanceof Error) && !answer.ok) return answer;
  await poll(paths, options, (left) => left instanceof NoDaemon);
  return { ok: true, running: false };
}

function asDaemonUnavailable(error: unknown): unknown {
  return error instanceof NoDaemon ? new AtcError("DAEMON_UNAVAILABLE", "daemon is not reachable after start-up") : error;
}

function exchangeOptions(paths: Paths, { requestTimeoutMs: timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, onNotice, env }: ClientOptions): ExchangeOptions {
  const workspace = env?.ATC_WORKSPACE?.trim();
  return { timeoutMs, ...authOf(paths), ...(workspace && { workspace }), ...(onNotice && { onNotice }) };
}

/** Send one request to the daemon, once one of this version or a newer one is listening. */
export async function sendRequest(request: Request, paths: Paths, options: ClientOptions = {}): Promise<Response> {
  if (request.method === "shutdown") return shutDown(request, paths, options);
  await ensureDaemon(paths, options);
  try {
    return await exchange(paths.socket, request, exchangeOptions(paths, options));
  } catch (error) {
    throw asDaemonUnavailable(error);
  }
}
