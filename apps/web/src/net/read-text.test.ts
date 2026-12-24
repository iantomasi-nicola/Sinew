import { describe, expect, it, vi } from "vitest";
import { readTextUpTo } from "./read-text";

describe("readTextUpTo", () => {
  it("reads the text, also when a character is split between two pieces", async () => {
    const bytes = new TextEncoder().encode("caffè €");
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    expect(await readTextUpTo(new Response(body), bytes.length)).toBe("caffè €");
    expect(await readTextUpTo(new Response(null, { status: 204 }), 10)).toBe("");
  });

  it("stops an endless answer at the limit instead of filling the memory", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({ pull: (controller) => controller.enqueue(new Uint8Array(1000)), cancel });
    expect(await readTextUpTo(new Response(body), 10_000)).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });
});
