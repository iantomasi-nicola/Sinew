import type { SupabaseRpcClient, WireRecord } from "@sinew/sync";

/** A stored cloud row: the wire record plus the position the server gave it. */
export interface CloudRow extends WireRecord {
  readonly serverSeq: number;
}

export interface CloudReply {
  readonly status: number;
  readonly body: unknown;
}

/**
 * A small in-memory stand-in for the two server functions of ADR 0002 (`push_records`, `pull_records`), speaking their
 * JSON. Last writer wins by stamp. It exists for tests only: unit tests call `client`, the browser tests answer the
 * HTTP requests of the real supabase-js with `call`. Nothing here ever reaches the network.
 */
export class FakeCloud {
  private readonly rows = new Map<string, CloudRow>();
  private seq = 0;
  /** Every call, in order, so a test can assert what the app sent. */
  readonly calls: { readonly fn: string; readonly args: Readonly<Record<string, unknown>> }[] = [];
  /** When set, every call answers with this failure instead (HTTP status and PostgREST code). */
  failWith: { readonly status: number; readonly code: string; readonly message: string } | null = null;

  constructor(private readonly now: () => number = () => Date.now()) {}

  private static key(r: { readonly collection: string; readonly id: string }): string {
    return `${r.collection}/${r.id}`;
  }

  /** Put records in the cloud as if another device had pushed them. */
  seed(records: readonly WireRecord[]): void {
    for (const r of records) this.rows.set(FakeCloud.key(r), { ...r, serverSeq: ++this.seq });
  }

  all(): readonly CloudRow[] {
    return [...this.rows.values()].sort((a, b) => a.serverSeq - b.serverSeq);
  }

  call(fn: string, args: Readonly<Record<string, unknown>>): CloudReply {
    this.calls.push({ fn, args });
    if (this.failWith !== null) return { status: this.failWith.status, body: { code: this.failWith.code, message: this.failWith.message, details: null, hint: null } };
    if (fn === "push_records") return { status: 200, body: this.push(args["batch"] as readonly WireRecord[]) };
    if (fn === "pull_records") return { status: 200, body: this.pull(Number(args["cursor"]), Number(args["lim"])) };
    return { status: 404, body: { code: "PGRST202", message: `no function ${fn}`, details: null, hint: null } };
  }

  private push(batch: readonly WireRecord[]): { results: unknown[]; serverTime: number } {
    const results = batch.map((row): unknown => {
      const head = { collection: row.collection, id: row.id, hlc: row.hlc };
      const current = this.rows.get(FakeCloud.key(row));
      if (current !== undefined && current.hlc === row.hlc) return { ...head, status: "duplicate" };
      if (current !== undefined && current.hlc > row.hlc) {
        const winner: WireRecord = { collection: current.collection, id: current.id, hlc: current.hlc, deleted: current.deleted, data: current.data };
        return { ...head, status: "superseded", winner };
      }
      this.rows.set(FakeCloud.key(row), { ...row, serverSeq: ++this.seq });
      return { ...head, status: "applied" };
    });
    return { results, serverTime: this.now() };
  }

  private pull(cursor: number, limit: number): unknown {
    const after = this.all().filter((r) => r.serverSeq > cursor);
    const rows = after.slice(0, limit);
    return { rows, nextCursor: rows.at(-1)?.serverSeq ?? cursor, hasMore: after.length > rows.length, serverTime: this.now() };
  }

  /** The `rpc` of a supabase-js client, for code that takes the client directly. */
  get client(): SupabaseRpcClient {
    return {
      rpc: async (fn, args) => {
        const { status, body } = this.call(fn, args);
        if (status === 200) return { data: body, error: null, status };
        const failure = body as { code: string; message: string };
        return { data: null, error: { message: failure.message, code: failure.code }, status };
      },
    };
  }
}
