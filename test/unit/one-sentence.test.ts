/**
 * One sentence says what this tool is, and it is the same one wherever a person meets it: npm, the
 * README, the browser's extension page, the store, and the list of Claude Code plugins.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(join(import.meta.dirname, "..", "..", path), "utf8");
const description = (path: string): string => (JSON.parse(read(path)) as { description: string }).description;
const firstLineAfter = (path: string, heading: string): string =>
  read(path).split(`${heading}\n`)[1]?.trimStart().split("\n")[0] ?? "";

describe("the sentence that says what this tool is", () => {
  it.each([
    ["in the README", () => firstLineAfter("README.md", "# Agentic Tab Context")],
    ["in the extension", () => description("extension/manifest.json")],
    ["in the store text", () => firstLineAfter("CHROMEWEBSTORE.md", "**Short description**")],
    ["in the Claude Code plugin", () => description(".claude-plugin/plugin.json")],
  ])("is the one on npm, word for word, %s", (_place, sentence) => {
    expect(sentence()).toBe(description("package.json"));
  });
});
