import { err, ok } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import type { AiClient, AiRequest } from "../../ai/client";
import { chooseRequest, groundFood, readChoice, readQueries, queryRequest, type Grounding } from "./ground";
import { fakeReference, GREEK_YOGURT, GREEK_YOGURT_CHOBANI } from "./test-support";

/* The AI is scripted: one answer for the «search texts» job and one for the «choose» job, told apart by their instructions. */

function scriptedAi(answers: { queries?: string; choice?: string }): AiClient & { readonly requests: AiRequest[] } {
  const requests: AiRequest[] = [];
  return {
    requests,
    async services() {
      return [{ provider: "gemini", model: "gemini-test" }];
    },
    async complete(_service, request) {
      requests.push(request);
      const text = request.system.includes("look up") ? answers.queries : answers.choice;
      return text === undefined ? err({ kind: "server", status: 503, message: "down" }) : ok({ text, model: "gemini-test-001" });
    },
    async check() {
      return ok(undefined);
    },
  };
}

const subject = { name: "Yogurt greco 0%", description: null };
const run = (ai: AiClient, reference = fakeReference([GREEK_YOGURT, GREEK_YOGURT_CHOBANI]), signal = new AbortController().signal): Promise<Grounding> => groundFood({ ai, reference }, subject, "it", signal);

describe("reading the search texts", () => {
  it("takes up to three, cut and without repeats", () => {
    expect(readQueries('{"queries":["yogurt, Greek, plain, nonfat","yogurt, Greek, plain, nonfat"," Greek yogurt ","a","b"]}')).toEqual({ ok: true, value: ["yogurt, Greek, plain, nonfat", "Greek yogurt", "a"] });
  });
  it("refuses an answer with none", () => {
    expect(readQueries('{"queries":[]}').ok).toBe(false);
    expect(readQueries("sorry").ok).toBe(false);
  });
});

describe("reading the choice", () => {
  const candidates = [GREEK_YOGURT, GREEK_YOGURT_CHOBANI];
  it("takes an id that was offered, as a number or a text", () => {
    expect(readChoice('{"fdcId":171312,"reason":"stesso alimento"}', candidates)).toEqual({ ok: true, value: { candidate: GREEK_YOGURT_CHOBANI, reason: "stesso alimento" } });
    expect(readChoice('{"fdcId":"330137"}', candidates)).toEqual({ ok: true, value: { candidate: GREEK_YOGURT, reason: null } });
  });
  it("takes null as «none is the same food»", () => {
    expect(readChoice('{"fdcId":null,"reason":"nessuno"}', candidates)).toEqual({ ok: true, value: { candidate: null, reason: "nessuno" } });
  });
  it("refuses an id that was not offered: the model cannot name a record out of thin air", () => {
    expect(readChoice('{"fdcId":999999}', candidates).ok).toBe(false);
  });
});

describe("the requests", () => {
  it("send no nutrient value to the model: only ids, descriptions and types", () => {
    const text = chooseRequest(subject, [GREEK_YOGURT], "it").text;
    expect(text).toContain('"fdcId":330137');
    expect(text).toContain("Yogurt, Greek, plain, nonfat");
    for (const hidden of ["10.3", "3.64", "0.108", "kcal", "61"]) expect(text).not.toContain(hidden);
  });
  it("are small tasks: quick, temperature 0, least thinking", () => {
    expect(queryRequest(subject)).toMatchObject({ quick: true, temperature: 0, thinkingLevel: "minimal" });
  });
});

describe("the whole lookup", () => {
  it("finds the record, searches each text once and takes the numbers from the record", async () => {
    const ai = scriptedAi({ queries: '{"queries":["yogurt, Greek, plain, nonfat","Greek yogurt"]}', choice: '{"fdcId":330137,"reason":"yogurt greco bianco senza grassi"}' });
    const reference = fakeReference([GREEK_YOGURT, GREEK_YOGURT_CHOBANI]);
    const grounded = await run(ai, reference);
    expect(grounded).toMatchObject({ kind: "matched", reason: "yogurt greco bianco senza grassi", model: "gemini-test-001" });
    expect(grounded.kind === "matched" && grounded.candidate.per100.kcal).toBe(61);
    expect(reference.searches).toEqual(["yogurt, Greek, plain, nonfat", "Greek yogurt"]);
    // The two searches returned the same two records: the AI is shown them once.
    expect(ai.requests[1]?.text.match(/"fdcId":330137/g)).toHaveLength(1);
  });

  it("says «none suitable» when the AI finds no same food", async () => {
    const grounded = await run(scriptedAi({ queries: '{"queries":["x"]}', choice: '{"fdcId":null,"reason":"sono tutti aromatizzati"}' }));
    expect(grounded).toEqual({ kind: "none", why: "none-suitable", queries: ["x"], reason: "sono tutti aromatizzati" });
  });

  it("says «no candidates» when the database has nothing, without asking the AI to choose", async () => {
    const ai = scriptedAi({ queries: '{"queries":["x"]}' });
    expect(await run(ai, fakeReference([]))).toMatchObject({ kind: "none", why: "no-candidates" });
    expect(ai.requests).toHaveLength(1);
  });

  it("reports a rate limit of the database as a failure of the database, not as «nothing found»", async () => {
    const grounded = await run(scriptedAi({ queries: '{"queries":["x","y"]}' }), fakeReference({ kind: "rate-limited", demoKey: true }));
    expect(grounded).toEqual({ kind: "failed", step: "reference", error: { kind: "rate-limited", demoKey: true } });
  });

  it("reports an AI that is down as a failure of the AI", async () => {
    const grounded = await run(scriptedAi({}));
    expect(grounded).toMatchObject({ kind: "failed", step: "ai" });
  });

  it("an AI that names an unknown id fails the choice (never a guessed record)", async () => {
    expect(await run(scriptedAi({ queries: '{"queries":["x"]}', choice: '{"fdcId":42}' }))).toMatchObject({ kind: "failed", step: "ai" });
  });
});
