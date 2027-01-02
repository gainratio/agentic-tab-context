/**
 * A line for whoever waits at the command line while their command still runs. It belongs to the one
 * request that is being handled, however deep in the code it comes up.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type Notice = (text: string) => void;

const request = new AsyncLocalStorage<Notice>();

export function withNotice<T>(notice: Notice, work: () => T): T {
  return request.run(notice, work);
}

export function currentNotice(): Notice | undefined {
  return request.getStore();
}
