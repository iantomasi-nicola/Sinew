import { describe, expect, it, vi } from "vitest";
import type { FunctionsClient } from "../../sync/functions";
import { deleteAccount, DELETE_ACCOUNT_FUNCTION, SERVER_CONFIRMATION } from "./delete";

const failing = (body: unknown, status = 502): FunctionsClient => ({
  invoke: vi.fn(async () => ({ data: null, error: { message: "x", context: new Response(JSON.stringify(body), { status }) } })),
});

describe("deleteAccount", () => {
  it("calls the function with the confirmation word and returns how many photos went", async () => {
    const invoke = vi.fn(async () => ({ data: { deleted: true, photosRemoved: 3 }, error: null }));
    const result = await deleteAccount({ invoke });
    expect(invoke).toHaveBeenCalledWith(DELETE_ACCOUNT_FUNCTION, { body: { confirm: SERVER_CONFIRMATION } });
    expect(result).toEqual({ ok: true, value: { photosRemoved: 3 } });
  });

  it.each([
    [{ error: "unauthorized" }, "signed-out"],
    [{ error: "photos-failed" }, "photos-failed"],
    [{ error: "delete-failed" }, "delete-failed"],
    [{ error: "unavailable" }, "unavailable"],
    [{ error: "something-new" }, "unavailable"],
    ["not an object", "unavailable"],
  ])("the answer %j is %s", async (body, expected) => {
    const result = await deleteAccount(failing(body));
    expect(result.ok ? "ok" : result.error).toBe(expected);
  });

  it("no answer at all is a network problem, and a request that throws too", async () => {
    const none: FunctionsClient = { invoke: async () => ({ data: null, error: { message: "fetch failed" } }) };
    expect(await deleteAccount(none)).toEqual({ ok: false, error: "network" });
    const throws: FunctionsClient = { invoke: async () => { throw new Error("offline"); } };
    expect(await deleteAccount(throws)).toEqual({ ok: false, error: "network" });
  });

  it("a reply that does not say deleted:true is not a success", async () => {
    expect((await deleteAccount({ invoke: async () => ({ data: { deleted: false }, error: null }) })).ok).toBe(false);
  });
});
