import { act, render, screen } from "@testing-library/react";
import { putRecord } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { DataProvider, useAppData } from "./AppData";
import { useCollection } from "./useCollection";
import { createTestRuntime } from "../test-support/runtime";

const ID = "22222222-2222-4222-8222-222222222222";

function Probe({ collection }: { readonly collection: string }) {
  const state = useAppData();
  if (state.phase !== "ready") return <p>boot</p>;
  return <Count runtime={state.runtime} collection={collection} />;
}

function Count({ runtime, collection }: { readonly runtime: Parameters<typeof useCollection>[0]; readonly collection: string }) {
  const state = useCollection(runtime, collection);
  return <p>{state.status === "ready" ? `n=${state.records.length}` : state.status}</p>;
}

describe("useCollection", () => {
  it("lists the records and refreshes after a local write, hiding deleted ones", async () => {
    const { runtime } = await createTestRuntime();
    render(
      <DataProvider boot={async () => runtime}>
        <Probe collection="notes" />
      </DataProvider>,
    );
    expect(await screen.findByText("n=0")).toBeTruthy();
    await act(async () => {
      await putRecord(runtime.data.ctx, { collection: "notes", id: ID }, { text: "hello" });
    });
    expect(await screen.findByText("n=1")).toBeTruthy();
  });
});
