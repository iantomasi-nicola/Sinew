import { describe, expect, it } from "vitest";

/**
 * The engine takes time, waiting and randomness from `SyncTiming` and the
 * data context only, which is what makes the simulation deterministic. The
 * root lint guards @sinew/domain this way; this test guards @sinew/sync.
 */
const sources = (import.meta as unknown as { glob(pattern: string, options: object): Record<string, string> }).glob("../src/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

const FORBIDDEN = /\b(Date|Math\.random|setTimeout|setInterval|setImmediate|queueMicrotask|performance|indexedDB|fetch)\b|@supabase\//;

/** Code only: comments may name what the code must not use. */
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("the sync core is deterministic", () => {
  it("reads no clock, timer, randomness, storage or network directly", () => {
    const files = Object.entries(sources);
    expect(files.length).toBeGreaterThan(5);
    for (const [file, text] of files) expect(`${file}: ${code(text).match(FORBIDDEN)?.[0] ?? "clean"}`).toBe(`${file}: clean`);
  });
});
