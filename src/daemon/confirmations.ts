/**
 * Single-use destructive-action confirmations (S-13). A risky action is not
 * executed when it is first requested: the daemon keeps the exact request for a
 * short TTL and returns CONFIRMATION_REQUIRED with a nonce. Only an explicit
 * `atc confirm <id>` (or the user-facing surface built on it) can execute that
 * stored request; `atc deny <id>` discards it.
 */
import { randomBytes } from "node:crypto";
import { AtcError } from "../contracts/errors.js";

export const CONFIRMATION_ID_PATTERN = /^cfm_[0-9a-f]{8}$/;
export const DEFAULT_CONFIRMATION_TTL_MS = 2 * 60 * 1000;
const MAX_PENDING = 128;

/** Marks a params object produced internally by the confirmation store. */
const CONFIRMED = Symbol("atc.confirmed");

export interface PendingAction {
  id: string;
  method: string;
  params: Record<string, unknown>;
  context: string;
  workspaceId: string;
  summary: string;
  risk: "commit";
  createdAt: string;
  expiresAt: string;
}

export interface ConfirmationStoreOptions {
  now?: () => Date;
  ttlMs?: number;
  random?: (size: number) => Uint8Array;
}

export class ConfirmationStore {
  private readonly pending = new Map<string, PendingAction>();
  private readonly now: () => Date;
  private readonly ttlMs: number;
  private readonly random: (size: number) => Uint8Array;

  constructor(options: ConfirmationStoreOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.ttlMs = options.ttlMs ?? DEFAULT_CONFIRMATION_TTL_MS;
    this.random = options.random ?? randomBytes;
  }

  create(input: { method: string; params: Record<string, unknown>; context: string; workspaceId: string; summary: string }): PendingAction {
    this.prune();
    if (this.pending.size >= MAX_PENDING) {
      const oldest = this.pending.keys().next().value;
      if (oldest !== undefined) this.pending.delete(oldest);
    }
    const createdAt = this.now();
    const entry = this.entry(input, createdAt);
    this.pending.set(entry.id, entry);
    return entry;
  }

  private entry(input: { method: string; params: Record<string, unknown>; context: string; workspaceId: string; summary: string }, createdAt: Date): PendingAction {
    return {
      id: this.nextId(),
      method: input.method,
      params: structuredClone(input.params),
      context: input.context,
      workspaceId: input.workspaceId,
      summary: input.summary.slice(0, 240),
      risk: "commit",
      createdAt: createdAt.toISOString(),
      expiresAt: new Date(createdAt.getTime() + this.ttlMs).toISOString(),
    };
  }

  /** Consume one pending confirmation. Unknown, expired, or already-used ids are rejected. */
  take(id: string): PendingAction | undefined {
    this.prune();
    const entry = this.pending.get(id);
    if (entry === undefined) return undefined;
    this.pending.delete(id);
    if (this.expired(entry)) return undefined;
    return entry;
  }

  deny(id: string): boolean {
    this.prune();
    return this.pending.delete(id);
  }

  list(): PendingAction[] {
    this.prune();
    return [...this.pending.values()].map((entry) => ({ ...entry }));
  }

  private prune(): void {
    for (const [id, entry] of this.pending) {
      if (this.expired(entry)) this.pending.delete(id);
    }
  }

  private expired(entry: PendingAction): boolean {
    return Date.parse(entry.expiresAt) <= this.now().getTime();
  }

  private nextId(): string {
    for (let attempt = 0; attempt < 1024; attempt += 1) {
      const id = `cfm_${Buffer.from(this.random(4)).toString("hex").slice(0, 8)}`;
      if (CONFIRMATION_ID_PATTERN.test(id) && !this.pending.has(id)) return id;
    }
    throw new AtcError("INTERNAL", "could not allocate a unique confirmation id");
  }
}

/** Attach the internal confirmation marker. It cannot be set by JSON clients. */
export function markConfirmed<T extends Record<string, unknown>>(params: T): T {
  Object.defineProperty(params, CONFIRMED, { value: true, enumerable: false, configurable: true });
  return params;
}

export function isConfirmed(params: Record<string, unknown>): boolean {
  return (params as Record<PropertyKey, unknown>)[CONFIRMED] === true;
}
