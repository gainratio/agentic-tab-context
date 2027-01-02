/**
 * The note that `atc shutdown` leaves in the home folder. While it is there, the browser doesn't
 * start the background program again by itself. The next `atc` command takes it away.
 */
import { existsSync, rmSync, writeFileSync } from "node:fs";
import type { Paths } from "../contracts/protocol.js";

export function keepStopped({ home, stopped }: Paths): void {
  if (existsSync(home)) writeFileSync(stopped, "", { mode: 0o600 }); // Without a home folder there is nothing to keep.
}

export function allowStart({ stopped }: Paths): void {
  rmSync(stopped, { force: true });
}

export function isStopped({ stopped }: Paths): boolean {
  return existsSync(stopped);
}
