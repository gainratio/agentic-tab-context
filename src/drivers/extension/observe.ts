/** Bounded before/after effect observation for live extension tabs. */
import type { ActionResult } from "../../contracts/types.js";
import { observedAction } from "../action-observe.js";
import type { PageSignature } from "../action-effect.js";
import { toPageSignature } from "../page-agent.js";

export function observeExtensionAction(
  run: () => Promise<ActionResult>,
  readPage: (op: { op: "signature" }) => Promise<unknown>,
  readLocation: () => Promise<{ url: string; title: string }>,
): Promise<ActionResult> {
  return observedAction(
    run,
    async () => toPageSignature(await readPage({ op: "signature" })),
    async () => {
      const direct = await readPage({ op: "signature" }).catch(() => null);
      if (direct !== null) return toPageSignature(direct);
      return locationSignature(readLocation);
    },
  );
}

async function locationSignature(readLocation: () => Promise<{ url: string; title: string }>): Promise<PageSignature | null> {
  try {
    const location = await readLocation();
    return { url: location.url, title: location.title };
  } catch {
    return null;
  }
}
