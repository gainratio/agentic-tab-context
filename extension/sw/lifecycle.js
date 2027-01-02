/** Sharing and capture belong to one connection with atc. They end with it, and the next one starts with nothing. */
import { runCommand } from "./commands.js";
import { send } from "./native.js";
import { runPageOp } from "./page.js";
import { stopSharingAll } from "./shared.js";

let captureConnected = false;
let captureGeneration = 0;
let captureCleanup = Promise.resolve();

export async function setCaptureConnection(connected) {
  captureConnected = connected;
  captureGeneration += 1;
  captureCleanup = captureCleanup.then(endAll);
  await captureCleanup;
}

export async function runConnectedCommand(command) {
  const admitted = captureConnected;
  const generation = captureGeneration;
  await captureCleanup;
  if (!admitted || !captureConnected || generation !== captureGeneration) {
    send({ type: "result", id: command.id, ok: false, error: "CONTEXT_CLOSED", message: "the daemon connection ended; bind the tab again" });
    return;
  }
  await runCommand(command);
}

async function endAll() {
  const tabs = await stopSharingAll();
  await Promise.all([...tabs.keys()].map((tabId) => runPageOp(tabId, { op: "unwatch" }).catch(() => undefined)));
}
