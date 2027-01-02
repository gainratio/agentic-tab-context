/** Both ways of driving a page, each with a real command line and a background program of its own. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Atc, cli } from "./cli.js";
import { type World, openWorld } from "./extension-world.js";

export const ROUTES = ["a shared tab", "a window that atc opens"] as const;
export type Route = (typeof ROUTES)[number];

export interface BothRoutes {
  atc: Record<Route, Atc>;
  /** The browser with the extension, where the person sits. */
  world: World;
  close(): Promise<void>;
}

/** The shared tab starts on `url`, the other window on an empty page. */
export async function openBothRoutes(url: string): Promise<BothRoutes> {
  const home = mkdtempSync(join(tmpdir(), "atc-rt-"));
  const managed = cli({ ATC_HOME: home });
  const world = await openWorld();
  await world.sharedTab(url);
  await managed("open", "chromium", "--headless");
  const close = async (): Promise<void> => {
    await managed("shutdown");
    await world.close();
    rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  };
  return { atc: { "a shared tab": world.atc, "a window that atc opens": managed }, world, close };
}
