import { ESLint } from "eslint";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const eslint = new ESLint({ cwd: ROOT });

async function messages(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(ROOT, file) });
  return (result?.messages ?? []).filter((m) => m.severity === 2).map((m) => `${m.ruleId}: ${m.message}`);
}

describe("package boundaries", () => {
  it("blocks UI, network and storage imports in the domain", async () => {
    for (const pkg of ["react", "react-router", "@supabase/supabase-js", "node:fs"]) {
      const out = await messages("packages/domain/src/x.ts", `import x from "${pkg}"; export default x;`);
      expect(out.join("\n"), pkg).toContain("no-restricted-imports");
    }
  });

  it("blocks imports from apps in the domain", async () => {
    const out = await messages("packages/domain/src/x.ts", `import x from "../../../apps/web/src/main"; export default x;`);
    expect(out.join("\n")).toContain("no-restricted-imports");
  });

  it("blocks impure globals in the domain", async () => {
    for (const code of ["export const a = fetch('/');", "export const b = Date.now();", "export const c = localStorage;", "export const d = Math.random();"]) {
      expect((await messages("packages/domain/src/x.ts", code)).join("\n"), code).toContain("no-restricted-globals");
    }
  });

  it("allows pure domain code", async () => {
    expect(await messages("packages/domain/src/x.ts", "export const add = (a: number, b: number): number => a + b;")).toEqual([]);
  });

  it("keeps the science package pure but lets it use Math", async () => {
    expect(await messages("packages/science/src/x.ts", "export const a = (n: number): number => Math.sqrt(n);")).toEqual([]);
    for (const code of ["export const a = Date.now();", "export const b = fetch('/');", "export const c = localStorage;"]) {
      expect((await messages("packages/science/src/x.ts", code)).join("\n"), code).toContain("no-restricted-globals");
    }
    for (const pkg of ["react", "@sinew/ui", "@sinew/tokens"]) {
      const out = await messages("packages/science/src/x.ts", `import x from "${pkg}"; export default x;`);
      expect(out.join("\n"), pkg).toContain("no-restricted-imports");
    }
  });

  it("blocks the web app from reaching into domain internals or spikes", async () => {
    for (const path of ["@sinew/domain/src/provenance", "../../../packages/domain/src/provenance", "../../../spikes/r1-sync/src/hlc"]) {
      const out = await messages("apps/web/src/x.ts", `import { a } from "${path}"; export default a;`);
      expect(out.join("\n"), path).toContain("no-restricted-imports");
    }
  });

  it("lets the web app import the domain public entry point", async () => {
    expect(await messages("apps/web/src/x.ts", `import { isProvenance } from "@sinew/domain"; export default isProvenance;`)).toEqual([]);
  });
});
