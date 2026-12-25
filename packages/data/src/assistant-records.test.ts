import type { ReferencedFact } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { parseAssistantAnswer } from "./assistant-answer";
import { ASSISTANT_COLLECTION, assistantExchangeFromData, refusedResult, type AssistantExchange } from "./assistant-records";
import { exportBackup, restoreBackup } from "./backup";
import { putRecord } from "./context";
import { exportFullBackup, previewFullBackup, restoreFullBackup } from "./full-backup";
import { APP_COLLECTION_SCHEMAS } from "./app-schemas";
import { LOCAL_ONLY_COLLECTIONS } from "./local-collections";
import { createMemoryStore } from "./memory-store";
import { makeContext } from "./test-support/fixtures";

const fact: ReferencedFact = { ref: "N1", category: "nutrition", label: "Energia", shown: "2.350 kcal", basis: "6 giorni su 7", provenance: "derived" };
const context = { facts: [fact], literals: [] };
const ID = "00000000-0000-4000-8000-0000000000c1";
const exchange: AssistantExchange = {
  id: ID, askedAtMs: 1_700_000_000_000, kind: "week", question: "Com'è andata?", period: "1 – 7 dic", screen: null, sent: "Domanda: Com'è andata?", model: "finto-1", tokens: 812, facts: [fact],
  result: { status: "answered", paragraphs: [[{ text: "In media " }, { ref: "N1" }]], proposals: [{ screen: "checkin", text: [{ text: "Segna il sonno" }] }] },
};

describe("the answer of the model", () => {
  const read = (value: unknown) => parseAssistantAnswer(typeof value === "string" ? value : `Ecco:\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``, context);

  it("becomes words and figures, with proposals that only point to a screen of the app", () => {
    expect(read({ kind: "answer", paragraphs: ["In media {{N1}}."], proposals: [{ screen: "checkin", text: "Segna il sonno" }] })).toEqual({
      ok: true,
      value: { status: "answered", paragraphs: [[{ text: "In media " }, { ref: "N1" }, { text: "." }]], proposals: [{ screen: "checkin", text: [{ text: "Segna il sonno" }] }] },
    });
  });
  it.each([
    ["", "empty"],
    ["Mi dispiace, non posso.", "unreadable"],
    [{ paragraphs: ["ciao"] }, "wrong-shape"],
    [{ kind: "answer", paragraphs: [] }, "wrong-shape"],
    [{ kind: "answer", paragraphs: ["ok"], proposals: [{ screen: "https://example.test", text: "vai" }] }, "wrong-shape"],
    [{ kind: "answer", paragraphs: ["Sono 2400 kcal"] }, "unsourced-number"],
    [{ kind: "answer", paragraphs: ["ok"], proposals: [{ screen: "meals", text: "Mangia 200 g di pasta" }] }, "unsourced-number"],
    [{ kind: "answer", paragraphs: ["Sono {{N7}}"] }, "unknown-reference"],
  ])("puts aside %j as %s", (value, reason) => {
    expect(read(value)).toEqual({ ok: false, error: reason });
  });
  it("drops the model's own words when it declines", () => {
    expect(read({ kind: "medical", paragraphs: ["Prendi 500 mg"] })).toEqual({ ok: true, value: { status: "medical" } });
  });
});

describe("the exchange on this device", () => {
  const device = () => makeContext(createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }), { schemas: APP_COLLECTION_SCHEMAS });
  const noPictures = { get: async () => undefined, put: async () => undefined };

  it("round-trips, and a record that names a missing figure is refused", () => {
    expect(assistantExchangeFromData(JSON.parse(JSON.stringify(exchange)))).toEqual({ ok: true, value: exchange });
    expect(assistantExchangeFromData({ ...exchange, facts: [] }).ok).toBe(false);
    const refused = { ...exchange, result: refusedResult("unsourced-number", "x".repeat(9000)) };
    expect(assistantExchangeFromData(refused).ok).toBe(true);
  });

  it("never waits to be sent, and is in a backup only when asked for", async () => {
    const ctx = device();
    expect((await putRecord(ctx, { collection: ASSISTANT_COLLECTION, id: ID }, exchange)).ok).toBe(true);
    expect(await ctx.store.list(ASSISTANT_COLLECTION)).toHaveLength(1);
    expect(await ctx.store.outbox()).toEqual([]);
    expect(await ctx.store.allRecords()).toEqual([]);
    expect(await exportBackup(ctx)).not.toContain(ASSISTANT_COLLECTION);
    expect((await exportFullBackup(ctx, noPictures)).text).not.toContain(ASSISTANT_COLLECTION);

    const options = { includeLocal: [ASSISTANT_COLLECTION] };
    const other = device();
    expect((await restoreBackup(other, await exportBackup(ctx, options), options)).ok).toBe(true);
    expect((await other.store.list(ASSISTANT_COLLECTION))[0]?.data).toEqual(exchange);
    expect(await other.store.outbox()).toEqual([]);

    const third = device();
    const preview = await previewFullBackup(third, (await exportFullBackup(ctx, noPictures, options)).text);
    if (!preview.ok) throw new Error(preview.error.reason);
    expect((await restoreFullBackup(third, preview.value, noPictures, "merge", options)).ok).toBe(true);
    expect(await third.store.list(ASSISTANT_COLLECTION)).toHaveLength(1);
  });
});
