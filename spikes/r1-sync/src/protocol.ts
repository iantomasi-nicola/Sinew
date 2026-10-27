import type { Hlc } from "./hlc";

/** `collection/id`. One record is one row, as in ADR 0002. */
export type Key = string;

/** A version of a record. `value === null` is a tombstone (deleted record). */
export interface RowVersion {
  readonly key: Key;
  readonly value: number | null;
  readonly hlc: Hlc;
}

export interface StoredRow extends RowVersion {
  readonly seq: number;
}

export type PushResult =
  | { readonly key: Key; readonly hlc: Hlc; readonly status: "applied" }
  | { readonly key: Key; readonly hlc: Hlc; readonly status: "duplicate" }
  | { readonly key: Key; readonly hlc: Hlc; readonly status: "superseded"; readonly winner: RowVersion }
  | { readonly key: Key; readonly hlc: Hlc; readonly status: "rejected-future" };

export interface PushRequest {
  readonly kind: "push";
  readonly client: string;
  readonly session: number;
  readonly rows: readonly RowVersion[];
}

export interface PushResponse {
  readonly kind: "push-result";
  readonly client: string;
  readonly session: number;
  readonly results: readonly PushResult[];
  readonly serverTime: number;
}

export interface PullRequest {
  readonly kind: "pull";
  readonly client: string;
  readonly session: number;
  readonly cursor: number;
  readonly limit: number;
}

export interface PullResponse {
  readonly kind: "pull-result";
  readonly client: string;
  readonly session: number;
  readonly rows: readonly StoredRow[];
  readonly nextCursor: number;
  readonly hasMore: boolean;
  readonly serverTime: number;
}

export type ToServer = PushRequest | PullRequest;
export type ToClient = PushResponse | PullResponse;
