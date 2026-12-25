import { err, ok, type Result } from "@sinew/domain";
import type { z } from "zod";
import {
  PullResponseSchema,
  PushResponseSchema,
  pullMismatch,
  pushMismatch,
  type PullResponse,
  type PushResponse,
  type WireRecord,
} from "./wire";

/**
 * Why a call failed, and so what the engine does next:
 * - `network`: unreachable, offline or timed out; retried, then «offline»;
 * - `unauthorized`: no valid session (HTTP 401, SQLSTATE 42501); not retried, the user signs in again;
 * - `quota-exceeded`: the account holds as many records as the server allows (PT413); not retried, nothing is lost: the writes stay in the outbox;
 * - `rate-limited`: too many pushes in a minute (PT429, HTTP 429); not retried at once, the next cycle sends them;
 * - `rejected-request`: the server refused the input (SQLSTATE 22023), a client bug; not retried;
 * - `server`: any other server failure; retried;
 * - `malformed-response`: the reply is not the documented JSON; retried (a proxy page, a partial body).
 */
export type TransportError = {
  readonly code: "network" | "unauthorized" | "rejected-request" | "quota-exceeded" | "rate-limited" | "server" | "malformed-response";
  readonly message: string;
};

/** The two server functions of ADR 0002. Implementations never throw: every failure is a `TransportError`. */
export interface SyncTransport {
  push(rows: readonly WireRecord[]): Promise<Result<PushResponse, TransportError>>;
  pull(cursor: number, limit: number): Promise<Result<PullResponse, TransportError>>;
}

/** What a raw RPC call returned, before any validation. `status` 0 means no HTTP response at all. */
export type RpcReply =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly status: number; readonly code: string; readonly message: string };

export type RpcCall = (fn: "push_records" | "pull_records", args: Readonly<Record<string, unknown>>) => Promise<RpcReply>;

/** SQLSTATE and PostgREST codes that mean «not signed in»: insufficient privilege, JWT expired or invalid. */
const UNAUTHORIZED_CODES = new Set(["42501", "PGRST301", "PGRST302", "PGRST303"]);

export function classifyFailure(reply: Extract<RpcReply, { ok: false }>): TransportError {
  const message = reply.message === "" ? `HTTP ${reply.status}` : reply.message;
  if (reply.status === 0) return { code: "network", message };
  if (reply.status === 401 || UNAUTHORIZED_CODES.has(reply.code)) return { code: "unauthorized", message };
  if (reply.code === "PT413") return { code: "quota-exceeded", message };
  if (reply.status === 429 || reply.code === "PT429") return { code: "rate-limited", message };
  if (reply.code === "22023") return { code: "rejected-request", message };
  return { code: "server", message };
}

function parse<T>(schema: z.ZodType<T>, data: unknown): Result<T, TransportError> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return ok(parsed.data);
  const issue = parsed.error.issues[0];
  const where = issue === undefined ? "" : `${issue.path.join(".") || "(root)"}: ${issue.message}`;
  return err({ code: "malformed-response", message: where });
}

/**
 * The transport over any RPC function with PostgREST semantics: it validates
 * every reply with the wire schemas and checks it answers the request asked.
 * The Supabase adapter and the test server both go through here.
 */
export function createRpcTransport(call: RpcCall): SyncTransport {
  const invoke = async (fn: "push_records" | "pull_records", args: Readonly<Record<string, unknown>>): Promise<Result<unknown, TransportError>> => {
    let reply: RpcReply;
    try {
      reply = await call(fn, args);
    } catch (cause) {
      return err({ code: "network", message: cause instanceof Error ? cause.message : String(cause) });
    }
    return reply.ok ? ok(reply.data) : err(classifyFailure(reply));
  };
  return {
    async push(rows) {
      const reply = await invoke("push_records", { batch: rows });
      if (!reply.ok) return reply;
      const response = parse(PushResponseSchema, reply.value);
      if (!response.ok) return response;
      const mismatch = pushMismatch(rows, response.value);
      return mismatch === null ? response : err({ code: "malformed-response", message: mismatch });
    },
    async pull(cursor, limit) {
      const reply = await invoke("pull_records", { cursor, lim: limit });
      if (!reply.ok) return reply;
      const page = parse(PullResponseSchema, reply.value);
      if (!page.ok) return page;
      const mismatch = pullMismatch(cursor, limit, page.value);
      return mismatch === null ? page : err({ code: "malformed-response", message: mismatch });
    },
  };
}

/**
 * The part of a Supabase client the transport uses, so the core never imports
 * `@supabase/supabase-js`: `rpc` resolves to `{ data, error, status }` and
 * `error` is a PostgrestError (`code` is the SQLSTATE or a PGRST code). On a
 * failed fetch supabase-js resolves with status 0 instead of throwing.
 */
export interface SupabaseRpcClient {
  rpc(
    fn: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ readonly data: unknown; readonly error: { readonly message: string; readonly code?: string } | null; readonly status: number }>;
}

/** The thin Supabase adapter: `supabase.rpc('push_records' | 'pull_records')`. */
export function createSupabaseTransport(client: SupabaseRpcClient): SyncTransport {
  return createRpcTransport(async (fn, args) => {
    const { data, error, status } = await client.rpc(fn, { ...args });
    if (error === null) return { ok: true, data };
    return { ok: false, status, code: error.code ?? "", message: error.message };
  });
}
