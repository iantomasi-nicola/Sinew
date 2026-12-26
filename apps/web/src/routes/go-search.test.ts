import { describe, expect, it } from "vitest";
import { matches, rank, readRecents, remember, RECENT_MAX } from "./go-search";

const memory = (initial?: string) => {
  let value = initial ?? null;
  return { getItem: () => value, setItem: (_: string, v: string) => void (value = v), get value() { return value; } };
};

describe("matches", () => {
  it("needs every word, in any order, ignoring case and accents", () => {
    expect(matches("Caffè lungo", "CAFFE")).toBe(true);
    expect(matches("Latte di prova", "prova latte")).toBe(true);
    expect(matches("Latte di prova", "latte pane")).toBe(false);
    expect(matches("Qualsiasi cosa", "   ")).toBe(true);
  });
});

describe("rank", () => {
  it("puts a label that starts with the text first, then one with a word that does, then the rest", () => {
    expect(rank("Latte di prova", "lat")).toBe(0);
    expect(rank("Pasta al latte", "lat")).toBe(1);
    expect(rank("Cioccolato", "lat")).toBe(2);
  });
});

describe("recents", () => {
  it("keeps the last choices, newest first, each once", () => {
    const store = memory();
    for (const n of [1, 2, 3, 4, 5, 6, 3]) remember(store, { id: `a${String(n)}`, label: `Voce ${String(n)}`, to: "/x" });
    const ids = readRecents(store).map((r) => r.id);
    expect(ids).toEqual(["a3", "a6", "a5", "a4", "a2"]);
    expect(ids).toHaveLength(RECENT_MAX);
  });

  it("ignores a stored value that is not what was written", () => {
    expect(readRecents(memory("not json"))).toEqual([]);
    expect(readRecents(memory('[{"id":"a","label":"b","to":"http://elsewhere"}]'))).toEqual([]);
    expect(readRecents(memory(null as unknown as string))).toEqual([]);
  });

  it("survives a storage that refuses to write", () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(() => remember(full, { id: "a", label: "b", to: "/c" })).not.toThrow();
  });
});
