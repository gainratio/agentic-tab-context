/** Rules about targets that don't need a browser: how to name one, and which of its matches to use. */
import { AtcError } from "../contracts/errors.js";
import type { Target } from "../contracts/types.js";

type SimpleTarget = Exclude<Target, { kind: "role" }>;

/** Human-readable description of a target for error messages, e.g. `role=button name="Delete" within="Red shirt" nth=1`. */
export function describeTarget(target: Target): string {
  const base = describeMatches(target);
  return target.nth === undefined ? base : `${base} nth=${target.nth}`;
}

function describeMatches(target: Target): string {
  const base = describeLocatorPart(target);
  return target.within === undefined ? base : `${base} within=${JSON.stringify(target.within)}`;
}

/** The locator value of a non-role target: its field is named after its kind (label.label, text.text, ...). */
function simpleValue(target: SimpleTarget): string {
  return (target as unknown as Record<string, string>)[target.kind] ?? "";
}

function describeLocatorPart(target: Target): string {
  if (target.kind !== "role") return `${target.kind}=${JSON.stringify(simpleValue(target))}`;
  return target.name === undefined ? `role=${target.role}` : `role=${target.role} name=${JSON.stringify(target.name)}`;
}

/** Which of `matched` visible elements to use: the only one, or the one `nth` names. Anything else is an error. */
export function chooseIndex(target: Target, matched: number): number {
  const label = describeTarget(target);
  if (matched === 0) throw new AtcError("TARGET_NOT_FOUND", `No visible element matches ${label}`, { matched: 0 });
  if (target.nth === undefined) {
    if (matched === 1) return 0;
    throw new AtcError("AMBIGUOUS_TARGET", `${matched} visible elements match ${label}; pass --nth N (0-based) to pick one`, { matched });
  }
  if (isValidNth(target.nth, matched)) return target.nth;
  const message = `nth=${String(target.nth)} is out of range: ${matched} visible element(s) match ${describeMatches(target)}`;
  throw new AtcError("TARGET_NOT_FOUND", message, { matched });
}

/** `nth` must be an integer in [0, matched). */
export function isValidNth(nth: number, matched: number): boolean {
  return Number.isInteger(nth) && nth >= 0 && nth < matched;
}

export interface SelectOptionInfo {
  label: string;
  value: string;
}

/**
 * Pick how to select `wanted` in a <select>: by label first, then by value.
 * Returns `null` when no option has that label or value.
 */
export function pickOption(options: readonly SelectOptionInfo[], wanted: string): { label: string } | { value: string } | null {
  if (options.some((option) => option.label === wanted)) return { label: wanted };
  if (options.some((option) => option.value === wanted)) return { value: wanted };
  return null;
}
