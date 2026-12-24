import { expect, it } from "vitest";

it("Zod reads the setting written before it loads, so it never tries to build code from text", async () => {
  await import("./zod-policy");
  const { z } = await import("zod");
  expect(z.config().jitless).toBe(true);
  expect(z.object({ a: z.number() }).safeParse({ a: 1 }).success).toBe(true);
});
