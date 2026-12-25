import { describe, expect, it, vi } from "vitest";
import { createHandler, ErrorReplySchema, ReplySchema, type HandlerDeps } from "./handler.ts";

const UID = "11111111-1111-4111-8111-111111111111";

/** A fake Storage with `photos` objects in the folder of UID and one in someone else's. */
function fake(photos: number, over: Partial<HandlerDeps> = {}) {
  const folder = new Set(Array.from({ length: photos }, (_, i) => `${UID}/p${i}.webp`));
  const other = new Set(["22222222-2222-4222-8222-222222222222/x.webp"]);
  const events: string[] = [];
  const deps: HandlerDeps = {
    authenticate: async (t) => (t === "user-token" ? UID : null),
    listPhotos: vi.fn(async (uid: string, limit: number) => [...(uid === UID ? folder : other)].slice(0, limit)),
    removePhotos: vi.fn(async (paths: readonly string[]) => {
      events.push(`remove:${paths.length}`);
      for (const p of paths) folder.delete(p);
      return paths.length;
    }),
    deleteUser: vi.fn(async (uid: string) => {
      events.push(`user:${uid}:${folder.size}`);
    }),
    ...over,
  };
  return { deps, folder, other, events };
}

const call = (deps: HandlerDeps, body: unknown = { confirm: "delete-my-account" }, headers: Record<string, string> = { authorization: "Bearer user-token" }, method = "POST") =>
  createHandler(deps)(new Request("https://x.supabase.co/functions/v1/delete-account", { method, headers: { "content-type": "application/json", ...headers }, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : null }));
const errorOf = async (r: Response) => ErrorReplySchema.parse(await r.json()).error;

describe("delete-account handler", () => {
  it("empties the folder through the Storage API, then deletes the user, and says how many photos went", async () => {
    const f = fake(250);
    const response = await call(f.deps);
    expect(response.status).toBe(200);
    expect(ReplySchema.parse(await response.json())).toEqual({ deleted: true, photosRemoved: 250 });
    expect(f.events).toEqual(["remove:100", "remove:100", "remove:50", `user:${UID}:0`]);
    expect(f.other.size).toBe(1);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("an account without photos is deleted at once", async () => {
    const f = fake(0);
    expect((await call(f.deps)).status).toBe(200);
    expect(f.deps.removePhotos).not.toHaveBeenCalled();
    expect(f.deps.deleteUser).toHaveBeenCalledWith(UID);
  });

  it("only ever touches the folder of the account the token belongs to", async () => {
    const f = fake(3);
    await call(f.deps, { confirm: "delete-my-account", userId: "22222222-2222-4222-8222-222222222222" });
    expect(f.deps.listPhotos).not.toHaveBeenCalled(); // extra keys are a bad request
    await call(f.deps);
    for (const [uid] of (f.deps.listPhotos as ReturnType<typeof vi.fn>).mock.calls) expect(uid).toBe(UID);
    expect(f.deps.deleteUser).toHaveBeenCalledTimes(1);
    expect(f.deps.deleteUser).toHaveBeenCalledWith(UID);
  });

  it.each([
    ["no header", {}],
    ["not a bearer", { authorization: "Basic abc" }],
    ["a token that is not a signed-in user", { authorization: "Bearer anon-key" }],
  ])("%s is 401 and nothing is touched", async (_n, headers) => {
    const f = fake(2);
    const r = await call(f.deps, undefined, headers);
    expect(r.status).toBe(401);
    expect(await errorOf(r)).toBe("unauthorized");
    expect(f.deps.listPhotos).not.toHaveBeenCalled();
    expect(f.deps.deleteUser).not.toHaveBeenCalled();
  });

  it.each([["no confirmation", {}], ["wrong word", { confirm: "yes" }], ["boolean", { confirm: true }], ["not JSON", "{oops"]])("%s is 400 and nothing is touched", async (_n, body) => {
    const f = fake(2);
    const r = await call(f.deps, body);
    expect(r.status).toBe(400);
    expect(await errorOf(r)).toBe("bad-request");
    expect(f.folder.size).toBe(2);
    expect(f.deps.deleteUser).not.toHaveBeenCalled();
  });

  it("only POST; the preflight is answered", async () => {
    const f = fake(0);
    expect((await call(f.deps, null, { authorization: "Bearer user-token" }, "GET")).status).toBe(405);
    expect((await call(f.deps, null, {}, "OPTIONS")).status).toBe(204);
  });

  it("an authentication service that is down is 503, not an open door", async () => {
    const f = fake(1, { authenticate: async () => { throw new Error("down"); } });
    expect((await call(f.deps)).status).toBe(503);
    expect(f.deps.deleteUser).not.toHaveBeenCalled();
  });

  it("if the photos cannot be listed or removed the account is NOT deleted", async () => {
    for (const over of [
      { listPhotos: async () => { throw new Error("storage down"); } },
      { removePhotos: async () => { throw new Error("storage down"); } },
      { removePhotos: async () => 0 },
    ] as Partial<HandlerDeps>[]) {
      const f = fake(3, over);
      const r = await call(f.deps);
      expect(r.status).toBe(502);
      expect(await errorOf(r)).toBe("photos-failed");
      expect(f.deps.deleteUser).not.toHaveBeenCalled();
    }
  });

  it("if the user cannot be deleted the photos are already gone and the call can be repeated", async () => {
    let failing = true;
    const f = fake(2, {});
    const deleteUser = vi.fn(async () => { if (failing) throw new Error("auth down"); });
    const deps = { ...f.deps, deleteUser };
    const first = await call(deps);
    expect(first.status).toBe(502);
    expect(await errorOf(first)).toBe("delete-failed");
    expect(f.folder.size).toBe(0);
    failing = false;
    const second = await call(deps);
    expect(second.status).toBe(200);
    expect(ReplySchema.parse(await second.json()).photosRemoved).toBe(0);
  });
});
