import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useTypedQuery } from "./use-typed";

describe("useTypedQuery", () => {
  it("keeps the keys typed while the address still answers with an older text", () => {
    const write = vi.fn();
    const { result, rerender } = renderHook(({ query }) => useTypedQuery(query, write), { initialProps: { query: "" } });
    act(() => result.current[1]("p"));
    act(() => result.current[1]("pa"));
    act(() => result.current[1]("pas"));
    // The address catches up one text at a time, late: the field must not go back to «p» or «pa».
    rerender({ query: "p" });
    expect(result.current[0]).toBe("pas");
    rerender({ query: "pa" });
    expect(result.current[0]).toBe("pas");
    rerender({ query: "pas" });
    expect(result.current[0]).toBe("pas");
    expect(write).toHaveBeenCalledTimes(3);
  });

  it("takes an address the field did not write (back button, a link)", () => {
    const { result, rerender } = renderHook(({ query }) => useTypedQuery(query, () => undefined), { initialProps: { query: "latte" } });
    expect(result.current[0]).toBe("latte");
    rerender({ query: "riso" });
    expect(result.current[0]).toBe("riso");
  });
});
