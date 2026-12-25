import { describe, expect, it } from "vitest";
import { createRpcTransport, createSupabaseTransport, type SupabaseRpcClient } from "../src/transport";
import { WireRecordSchema, type WireRecord } from "../src/wire";
import { SimServer, validateBatch } from "./support/server";

/**
 * Contract of the transport against the JSON of the SQL functions. The
 * fixtures are the synthetic rows of supabase/tests (10_push, 15_validation,
 * 30_pull), written as Postgres returns them.
 */
const hlc = (wall: number, counter: number, node: string): string => `${String(wall).padStart(15, "0")}:${String(counter).padStart(6, "0")}:${node}`;
const row = (collection: string, id: string, stamp: string, v: number | null): WireRecord => ({
  collection,
  id,
  hlc: stamp,
  deleted: v === null,
  data: v === null ? null : { v },
});
const K = "a0000000-0000-4000-8000-000000000001";

/** A Supabase client double: `rpc` answers what the test says, recording the calls. */
function client(answer: (fn: string, args: Record<string, unknown>) => { data: unknown; error: { message: string; code?: string } | null; status: number }) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const fake: SupabaseRpcClient = {
    rpc(fn, args) {
      calls.push({ fn, args });
      return Promise.resolve(answer(fn, args));
    },
  };
  return { fake, calls };
}

describe("push_records replies", () => {
  it("accepts every status of 10_push.sql, winner included", async () => {
    const rows = [row("meals", K, hlc(1000, 0, "phone"), 1), row("meals", K, hlc(999, 5, "tablet"), 7), row("meals", K, hlc(1000, 1, "phone"), 2)];
    const data = {
      serverTime: 1_800_000_000_000,
      results: [
        { id: K, hlc: hlc(1000, 0, "phone"), status: "duplicate", collection: "meals" },
        {
          id: K,
          hlc: hlc(999, 5, "tablet"),
          status: "superseded",
          winner: { id: K, hlc: hlc(1000, 0, "phone"), data: { v: 1 }, deleted: false, collection: "meals" },
          collection: "meals",
        },
        { id: K, hlc: hlc(1000, 1, "phone"), status: "applied", collection: "meals" },
      ],
    };
    const { fake, calls } = client(() => ({ data, error: null, status: 200 }));
    const reply = await createSupabaseTransport(fake).push(rows);
    expect(calls).toEqual([{ fn: "push_records", args: { batch: rows } }]);
    expect(reply.ok && reply.value.results.map((r) => r.status)).toEqual(["duplicate", "superseded", "applied"]);
    expect(reply.ok && reply.value.serverTime).toBe(1_800_000_000_000);
  });

  it("matches results case-insensitively: Postgres answers uuids in lower case", async () => {
    const upper = "A0000000-0000-4000-8000-0000000000FF";
    const data = { results: [{ collection: "meals", id: upper.toLowerCase(), hlc: hlc(1000, 0, "phone"), status: "applied" }], serverTime: 1 };
    const reply = await createSupabaseTransport(client(() => ({ data, error: null, status: 200 })).fake).push([row("meals", upper, hlc(1000, 0, "phone"), 1)]);
    expect(reply.ok).toBe(true);
  });

  it.each([
    ["no serverTime", { results: [] }],
    ["an unknown status", { results: [{ collection: "meals", id: K, hlc: hlc(1, 0, "a"), status: "maybe" }], serverTime: 1 }],
    ["superseded without winner", { results: [{ collection: "meals", id: K, hlc: hlc(1, 0, "a"), status: "superseded" }], serverTime: 1 }],
    ["fewer results than rows", { results: [], serverTime: 1 }],
    ["a result for another row", { results: [{ collection: "meals", id: K, hlc: hlc(2, 0, "a"), status: "applied" }], serverTime: 1 }],
    [
      "a winner of another record",
      {
        results: [
          { collection: "meals", id: K, hlc: hlc(1, 0, "a"), status: "superseded", winner: row("meals", "a0000000-0000-4000-8000-000000000009", hlc(3, 0, "b"), 1) },
        ],
        serverTime: 1,
      },
    ],
    ["serverTime beyond 2^53", { results: [{ collection: "meals", id: K, hlc: hlc(1, 0, "a"), status: "applied" }], serverTime: 2 ** 60 }],
    ["an HTML page from a proxy", "<html>502</html>"],
    ["null", null],
  ])("turns %s into malformed-response, never an exception", async (_label, data) => {
    const reply = await createSupabaseTransport(client(() => ({ data, error: null, status: 200 })).fake).push([row("meals", K, hlc(1, 0, "a"), 1)]);
    expect(reply.ok ? "ok" : reply.error.code).toBe("malformed-response");
  });
});

describe("pull_records replies", () => {
  it("accepts the row shape of 30_pull.sql and keeps the record fields for the data layer", async () => {
    const data = {
      rows: [
        { id: "90000000-0000-4000-8000-000000000001", hlc: hlc(1001, 0, "pc"), data: { v: 1 }, deleted: false, serverSeq: 7, collection: "logs" },
        { id: "90000000-0000-4000-8000-000000000002", hlc: hlc(1002, 0, "pc"), data: null, deleted: true, serverSeq: 9, collection: "logs" },
      ],
      hasMore: true,
      nextCursor: 9,
      serverTime: 1_800_000_000_000,
    };
    const { fake, calls } = client(() => ({ data, error: null, status: 200 }));
    const page = await createSupabaseTransport(fake).pull(5, 2);
    expect(calls).toEqual([{ fn: "pull_records", args: { cursor: 5, lim: 2 } }]);
    expect(page.ok && page.value.rows[1]).toEqual(data.rows[1]);
  });

  it("accepts an empty page that keeps the cursor", async () => {
    const page = await createSupabaseTransport(client(() => ({ data: { rows: [], nextCursor: 5, hasMore: false, serverTime: 1 }, error: null, status: 200 })).fake).pull(5, 10);
    expect(page.ok).toBe(true);
  });

  it.each([
    ["a row at or before the cursor", { rows: [{ serverSeq: 5 }], nextCursor: 5, hasMore: false, serverTime: 1 }],
    ["rows out of order", { rows: [{ serverSeq: 8 }, { serverSeq: 7 }], nextCursor: 8, hasMore: false, serverTime: 1 }],
    ["a cursor that does not follow the rows", { rows: [{ serverSeq: 6 }], nextCursor: 9, hasMore: false, serverTime: 1 }],
    ["a cursor going back", { rows: [], nextCursor: 4, hasMore: false, serverTime: 1 }],
    ["more rows than the limit", { rows: [{ serverSeq: 6 }, { serverSeq: 7 }, { serverSeq: 8 }], nextCursor: 8, hasMore: false, serverTime: 1 }],
    ["an empty page with more to come", { rows: [], nextCursor: 5, hasMore: true, serverTime: 1 }],
    ["a row without serverSeq", { rows: [{ collection: "logs" }], nextCursor: 5, hasMore: false, serverTime: 1 }],
  ])("refuses %s", async (_label, data) => {
    const page = await createSupabaseTransport(client(() => ({ data, error: null, status: 200 })).fake).pull(5, 2);
    expect(page.ok ? "ok" : page.error.code).toBe("malformed-response");
  });
});

describe("errors", () => {
  it.each([
    [0, "", "TypeError: fetch failed", "network"],
    [401, "PGRST301", "JWT expired", "unauthorized"],
    [403, "42501", "push_records: not authenticated", "unauthorized"],
    [400, "22023", "push_records: row 1: id must be a UUID", "rejected-request"],
    [413, "PT413", "sinew: quota-rows: this account holds 200000 records", "quota-exceeded"],
    [429, "PT429", "sinew: rate-limited: too many sync pushes", "rate-limited"],
    [429, "", "", "rate-limited"],
    [500, "XX000", "internal error", "server"],
    [503, "", "", "server"],
  ])("HTTP %i with code %j is %s", async (status, code, message, expected) => {
    const reply = await createSupabaseTransport(client(() => ({ data: null, error: { message, code }, status })).fake).pull(0, 1);
    expect(reply.ok ? "ok" : reply.error.code).toBe(expected);
  });

  it("a client that throws is a network failure, not an exception", async () => {
    const transport = createRpcTransport(() => Promise.reject(new Error("socket hang up")));
    expect(await transport.push([])).toEqual({ ok: false, error: { code: "network", message: "socket hang up" } });
  });
});

describe("the client never sends what push_records refuses", () => {
  // Every malformed row of 15_validation.sql: the SQL refuses the whole batch (22023).
  const ok = row("meals", K, hlc(1000, 0, "phone"), 1);
  const without = (field: keyof WireRecord): Record<string, unknown> => Object.fromEntries(Object.entries(ok).filter(([k]) => k !== field));
  const bad: readonly unknown[] = [
    without("collection"),
    { ...ok, collection: "" },
    { ...ok, collection: "x".repeat(65) },
    { ...ok, collection: 5 },
    { ...ok, id: "not-a-uuid" },
    { ...ok, id: "{a0000000-0000-4000-8000-000000000001}" },
    { ...ok, hlc: "1000:000000:phone" },
    { ...ok, hlc: "000000000001000:0:phone" },
    { ...ok, hlc: "000000000001000:000000:Phone" },
    { ...ok, hlc: "000000000001000:000000:" },
    { ...ok, hlc: `000000000001000:000000:${"n".repeat(65)}` },
    { ...ok, deleted: "false" },
    without("deleted"),
    without("data"),
    { ...ok, data: null },
    { ...ok, deleted: true },
  ];

  it.each(bad.map((b) => [JSON.stringify(b), b]))("%s fails the wire schema and the model server alike", (_label, b) => {
    expect(WireRecordSchema.safeParse(b).success).toBe(false);
    expect(typeof validateBatch([b])).toBe("string");
  });

  it("valid rows pass both, a batch of 500 is the limit", () => {
    expect(WireRecordSchema.safeParse(ok).success).toBe(true);
    expect(Array.isArray(validateBatch(Array.from({ length: 500 }, () => ok)))).toBe(true);
    expect(typeof validateBatch(Array.from({ length: 501 }, () => ok))).toBe("string");
    expect(new SimServer().rpc("pull_records", { cursor: -1, lim: 10 }, 0)).toMatchObject({ ok: false, code: "22023" });
    expect(new SimServer().rpc("pull_records", { cursor: 0, lim: 1001 }, 0)).toMatchObject({ ok: false, code: "22023" });
  });
});
