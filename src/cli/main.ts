/**
 * atc CLI entry: parse argv, send one request to the daemon (or run local
 * setup), print exactly one line of compact JSON on stdout, and return the exit code.
 */
import { isAtcError } from "../contracts/errors.js";
import { resolvePaths } from "../contracts/paths.js";
import type { ErrorResponse, Paths, Request, Response } from "../contracts/protocol.js";
import { DAEMON_PROTOCOL_VERSION, PACKAGE_VERSION } from "../contracts/version.js";
import { parseArgs, USAGE } from "./args.js";
import { makeRoom, sendRequest } from "./client.js";
import { runSetup } from "./setup.js";

export type Transport = (request: Request, paths: Paths, env: NodeJS.ProcessEnv) => Promise<Response>;

export interface MainIo {
  stdout: (s: string) => void;
  env?: NodeJS.ProcessEnv;
  transport?: Transport;
}

const RESERVED_KEYS = new Set(["ok", "error", "message"]);

/** Lines for the person go to stderr, so stdout stays one line of JSON. */
const onNotice = (text: string): void => void process.stderr.write(`${text}\n`);
const defaultTransport: Transport = (request, paths, env) => sendRequest(request, paths, { env, onNotice });

function errorResponse(error: unknown): ErrorResponse {
  if (isAtcError(error)) {
    const details = Object.fromEntries(Object.entries(error.details).filter(([key]) => !RESERVED_KEYS.has(key)));
    return { ok: false, error: error.code, message: error.message, ...details };
  }
  const message = error instanceof Error ? error.message : String(error);
  return { ok: false, error: "INTERNAL", message };
}

function serialize(response: Response): string {
  try {
    return JSON.stringify(response);
  } catch (error) {
    return JSON.stringify(errorResponse(new Error(`unserializable output: ${String(error)}`)));
  }
}

function writeProcessStdout(line: string): Promise<void> {
  return new Promise((resolve) => {
    process.stdout.write(line, () => resolve());
  });
}

async function run(argv: string[], env: NodeJS.ProcessEnv, transport: Transport): Promise<Response> {
  try {
    const parsed = parseArgs(argv);
    if ("help" in parsed) return { ok: true, usage: [...USAGE] };
    if ("version" in parsed) return { ok: true, version: PACKAGE_VERSION, protocol: DAEMON_PROTOCOL_VERSION };
    if ("setup" in parsed) return await setUp(env);
    return await transport(parsed, resolvePaths(env), env);
  } catch (error) {
    return errorResponse(error);
  }
}

async function setUp(env: NodeJS.ProcessEnv): Promise<Response> {
  const installed = runSetup(env);
  await makeRoom(resolvePaths(env), { onNotice });
  return installed;
}

export async function main(argv: string[], io?: MainIo): Promise<number> {
  const env = io?.env ?? process.env;
  const response = await run(argv, env, io?.transport ?? defaultTransport);
  const line = `${serialize(response)}\n`;
  if (io === undefined) await writeProcessStdout(line);
  else io.stdout(line);
  return response.ok === true ? 0 : 1;
}
