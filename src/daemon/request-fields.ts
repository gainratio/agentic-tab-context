/**
 * What each command and each kind of target takes. A request can come from a newer `atc`, so a field
 * that isn't listed is refused and never dropped: "click Delete in the row Red shirt" without its row
 * would still click something.
 */
import { AtcError } from "../contracts/errors.js";
import type { Method, Request } from "../contracts/protocol.js";
import type { Target } from "../contracts/types.js";

type ParamsOf<M extends Method, R = Request> = R extends { method: infer N; params: infer P } ? (M extends N ? P : never) : never;
type FieldsOf<T> = Readonly<Record<keyof T, true>>;

const TAB = { context: true } as const;
const TABS = { ...TAB, each: true } as const;

export const PARAM_FIELDS: { readonly [M in Method]: FieldsOf<ParamsOf<M>> } = {
  open: { browser: true, profile: true, headless: true, use: true },
  tabs: { browser: true, query: true, active: true },
  bind: { tab: true, query: true, url: true, title: true, browser: true, active: true, use: true, keepAlive: true, workspace: true },
  bindings: { query: true, browser: true },
  list: {},
  use: TAB,
  current: {},
  close: TAB,
  goto: { ...TAB, url: true },
  back: TAB,
  forward: TAB,
  reload: TAB,
  inspect: TAB,
  screenshot: { ...TAB, out: true, fullPage: true, redact: true, allowOutside: true },
  console: { ...TAB, since: true },
  network: { ...TAB, since: true },
  click: { ...TABS, target: true },
  type: { ...TABS, target: true, value: true },
  select: { ...TABS, target: true, value: true },
  press: { ...TABS, key: true },
  upload: { ...TABS, target: true, file: true },
  keepalive: { ...TAB, mode: true },
  audit: { limit: true },
  doctor: {},
  ping: {},
  shutdown: { pid: true },
};

const ANY_TARGET = { kind: true, nth: true, within: true } as const;

export const TARGET_FIELDS: { readonly [K in Target["kind"]]: FieldsOf<Extract<Target, { kind: K }>> } = {
  role: { ...ANY_TARGET, role: true, name: true },
  label: { ...ANY_TARGET, label: true },
  text: { ...ANY_TARGET, text: true },
  placeholder: { ...ANY_TARGET, placeholder: true },
  testid: { ...ANY_TARGET, testid: true },
  selector: { ...ANY_TARGET, selector: true },
};

/** Longest part of an unknown name that is repeated in the error. */
const LONGEST_NAME = 64;

export function refuseUnknown(given: object, known: object, what: string): void {
  const unknown = Object.keys(given).find((field) => !Object.hasOwn(known, field));
  if (unknown === undefined) return;
  const takes = Object.keys(known).join(", ") || "nothing";
  throw new AtcError("INVALID_ARGUMENT", `${what} doesn't take ${JSON.stringify(unknown.slice(0, LONGEST_NAME))}, so nothing was done; it takes: ${takes}`);
}
