/** Checked from out here: `.dagger/tests` can't tell anybody that nobody runs them. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const CI_MODULE = join(import.meta.dirname, "../../.dagger/src/agentic_tab_context/main.py");

it("runs the tests of the CI module itself", () => {
  expect(readFileSync(CI_MODULE, "utf8")).toContain("await self._module_gate(source).sync()");
});
