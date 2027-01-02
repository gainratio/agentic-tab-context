/**
 * Strict, dependency-free argv parser for the atc CLI. It never guesses: any
 * unknown, duplicated, missing or malformed argument is INVALID_ARGUMENT.
 */
import { COMMANDS } from "./argv/commands.js";
import { type ParseResult, invalid } from "./argv/grammar.js";
import { HELP_TOKENS, HelpSignal, checkPositionalCount, tokenize } from "./argv/tokenize.js";

export type { ParseResult } from "./argv/grammar.js";

const VERSION_TOKENS = new Set(["version", "--version", "-v"]);

export function parseArgs(argv: readonly string[]): ParseResult {
  const [command, ...rest] = argv;
  if (command === undefined || command === "help" || HELP_TOKENS.has(command)) {
    if (rest.length > 0) invalid(`help: unexpected argument "${rest[0] ?? ""}"`);
    return { help: true };
  }
  if (VERSION_TOKENS.has(command)) {
    if (rest.length > 0) invalid(`version: unexpected argument "${rest[0] ?? ""}"`);
    return { version: true };
  }
  const spec = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  if (spec === undefined) invalid(`unknown command "${command}"; run "atc help" for usage`);
  return parseCommand(command, rest, spec);
}

function parseCommand(command: string, rest: readonly string[], spec: (typeof COMMANDS)[string]): ParseResult {
  try {
    const parsed = tokenize(command, rest, spec);
    checkPositionalCount(parsed, spec);
    return spec.build(parsed);
  } catch (error) {
    if (error instanceof HelpSignal) return { help: true };
    throw error;
  }
}

export const USAGE: readonly string[] = [
  "atc bind [query] [--query Q] [--url U] [--title T] [--browser B] [--tab ID] [--active] [--use] [--keep-alive]   bind to an already-open tab",
  "atc keepalive [on|off|status] [--context C]   prevent tab discard and idle session logout while bound",
  "atc bindings [--query Q] [--browser B]   list every open context in the daemon registry",
  "atc tabs [query] [--query Q] [--browser B] [--active]   list all open tabs across Chrome, Safari, Firefox, Brave, Edge, and Extension",
  "atc open <browser> [--profile P] [--headless] [--use]   browser: chromium | chrome | brave | edge | firefox | safari | webkit | extension; --headless without --profile starts empty",
  "atc list",
  "atc use <ctx>   make a tab the current one; while several are shared, every command still needs --context",
  "atc audit [limit]   show the sanitized audit trail (most recent first)",
  "atc current",
  "atc close [ctx] [--context C]",
  "atc goto <url> [--context C]   relative URLs resolve against the current page",
  "atc back | forward | reload [--context C]",
  "atc inspect [--context C]",
  "atc screenshot [--out F] [--full-page] [--redact] [--no-redact] [--allow-outside] [--context C]   redacts secret fields and unreadable regions by default; --no-redact opts out; --out outside the managed folder needs --allow-outside",
  "atc console [--since N] [--context C]",
  "atc network [--since N] [--context C]",
  "atc click <target> [--context C] [--each]",
  "atc type <target> --value V [--context C] [--each]",
  "atc select <target> --value V [--context C] [--each]",
  "atc press <key> [--context C] [--each]   key: Enter | Escape | Tab | Space | Backspace | Delete | ArrowUp | ArrowDown | ArrowLeft | ArrowRight | Home | End | PageUp | PageDown",
  "atc upload <file> <target> [--context C]   a shared tab takes files of up to 8 MiB",
  "atc setup   install the agentic-tab-context skill for Claude Code, Codex, and Antigravity",
  "atc doctor | status   check browser executables, live tabs, extension bridge, and daemon status",
  "atc version | --version   print CLI and daemon protocol version",
  "atc shutdown   stop the background daemon; it stays stopped until the next atc command",
  "atc help",
  "target: exactly one of --role R [--name N] | --label L | --text T | --placeholder P | --testid ID | --selector CSS, plus optional --within TEXT (only in the row, card or titled section that shows this text) and --nth N (0-based)",
  "matching is exact and visible-only, except that in a shared tab --name also finds the only control whose name contains it, if it has six letters or more; ambiguity fails with AMBIGUOUS_TARGET, absence with TARGET_NOT_FOUND; the answer's control says which one was used",
  "flags accept --flag value or --flag=value; -c is short for --context; -- ends flag parsing",
  "output: exactly one JSON object on stdout; exit code 0 iff ok is true",
];
