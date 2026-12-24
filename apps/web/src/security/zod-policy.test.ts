import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("Zod reads the setting written before it loads, so it never tries to build code from text", async () => {
  await import("./zod-policy");
  const { z } = await import("zod");
  expect(z.config().jitless).toBe(true);
  expect(z.object({ a: z.number() }).safeParse({ a: 1 }).success).toBe(true);
});

it("is imported by the boot script itself, so it runs before any file that carries Zod", () => {
  const boot = readFileSync(resolve(process.cwd(), "index.html"), "utf8").match(/<script type="module">([\s\S]*?)<\/script>/)?.[1] ?? "";
  expect(boot).toMatch(/^\s*import "\/src\/security\/zod-policy\.ts";/m);
});
