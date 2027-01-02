/**
 * docs/SPEC.md says it lists every command and every error code. This keeps that true in both
 * directions: nothing missing from the page, and nothing on the page that `atc` doesn't have.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMMANDS } from "../../src/cli/argv/commands.js";
import { ERROR_CODES } from "../../src/contracts/errors.js";

const SPEC = readFileSync(join(import.meta.dirname, "..", "..", "docs", "SPEC.md"), "utf8");

/** `args.ts` answers these two itself, so they are not in the command table. */
const COMMANDS_OUTSIDE_THE_TABLE = ["help", "version"];

function firstColumn(heading: string): string[] {
  const section = SPEC.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
  const rows = section.split("\n").filter((line) => line.startsWith("| `"));
  return rows.map((row) => row.replaceAll("\\|", " ").split("|")[1] ?? "");
}

function documentedCommands(): string[] {
  const names = firstColumn("Commands").map((cell) => cell.replace(/\[[^\]]*\]|<[^>]*>|--[a-z-]+/g, ""));
  return names.flatMap((cell) => cell.match(/[a-z]+/g) ?? []).filter((word) => word !== "atc");
}

describe("the reference page", () => {
  it("lists exactly the commands that exist", () => {
    expect(documentedCommands().sort()).toEqual([...Object.keys(COMMANDS), ...COMMANDS_OUTSIDE_THE_TABLE].sort());
  });

  it("lists exactly the error codes that exist", () => {
    const documented = firstColumn("Output").flatMap((cell) => cell.match(/[A-Z_]{2,}/g) ?? []);
    expect(documented.sort()).toEqual([...ERROR_CODES].sort());
  });
});
