import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LATER_UI, START } from "../build/chunks";

const SRC = resolve(import.meta.dirname);

/** The modules the first visit loads statically (what `build/chunks.ts` calls `START`, and what `main.tsx` shows first). Lazy `import()` is not followed. */
function startClosure(): readonly string[] {
  const resolveModule = (from: string, spec: string): string | null => {
    const base = resolve(dirname(from), spec);
    return [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((file) => existsSync(file)) ?? null;
  };
  const seen = new Set<string>();
  const pending = [...START.map((path) => join(SRC, path)), join(SRC, "main.tsx")];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(?!type\b)[^"';]*?from\s+"(\.[^"]+)"|^import\s+"(\.[^"]+)"/gm)) {
      const spec = match[1] ?? match[2] ?? "";
      if (spec.endsWith(".css")) continue;
      const next = resolveModule(file, spec);
      if (next !== null) pending.push(next);
    }
  }
  return [...seen].map((file) => relative(SRC, file));
}

/** The features Today itself shows; any other feature in the first visit is a screen that arrived by accident (SNW-5000). */
const FEATURES_AT_START = ["backup", "checkin", "icu", "mealplan", "pantry", "progress", "supplements", "today", "training"];

describe("the first visit (apps/web/scripts/budget.mjs counts its size; this says what is in it)", () => {
  // `features/<name>/routes.ts` only names a screen's URL: the shell needs it to build the navigation, the screen itself stays lazy.
  const closure = startClosure().filter((file) => !/^features\/[^/]+\/routes\.ts$/.test(file));

  it("carries only the features Today shows", () => {
    const features = new Set(closure.flatMap((file) => /^features\/([^/]+)\//.exec(file)?.[1] ?? []));
    expect([...features].filter((name) => !FEATURES_AT_START.includes(name))).toEqual([]);
  });

  it("draws none of the shared components kept for later screens: one import would bring the whole `ui-more` file into the first download", () => {
    const index = readFileSync(join(SRC, "../../../packages/ui/src/index.ts"), "utf8");
    const home = new Map([...index.matchAll(/^export \{([^}]*)\} from "\.\/([^"]+)"/gm)].flatMap((m) => (m[1] ?? "").split(",").map((name) => [name.trim(), `packages/ui/src/${m[2] ?? ""}.tsx`] as const)));
    expect([...home.values()].filter((path) => LATER_UI.test(path)).length).toBeGreaterThan(8);
    const offenders = closure.flatMap((file) =>
      [...readFileSync(join(SRC, file), "utf8").matchAll(/^import \{([^}]*)\} from "@sinew\/ui"/gm)]
        .flatMap((m) => (m[1] ?? "").split(",").map((name) => name.trim()))
        .filter((name) => LATER_UI.test(home.get(name) ?? ""))
        .map((name) => `${file}: ${name}`),
    );
    expect(offenders).toEqual([]);
  });

  it("reads the short catalogs (`*-core`), never a feature's whole catalog: those load with their screens", () => {
    const whole = closure.filter((file) => /(^|\/)(data-)?messages\.ts$/.test(file) && file !== "i18n/messages.ts" && !/^features\/today\//.test(file));
    expect(whole).toEqual([]);
  });

  it("never imports the record schemas statically: they arrive on demand (createLazySchemas), not in the first download", () => {
    const offenders = closure.filter((file) => /@sinew\/data\/app-schemas|app-schemas/.test(readFileSync(join(SRC, file), "utf8")) && !file.startsWith("data/runtime.ts"));
    expect(offenders).toEqual([]);
    const runtime = readFileSync(join(SRC, "data/runtime.ts"), "utf8");
    expect(runtime).not.toMatch(/^import[^;]*app-schemas/m);
    expect(runtime).toMatch(/await import\("@sinew\/data\/app-schemas"\)/);
  });

  it("does not load the update button, which starts the service worker (its download of the whole app competes with the first content)", () => {
    expect(closure).not.toContain("pwa/UpdateControl.tsx");
  });

  it("does not load the backup export (it reads the photo store) before someone asks for a backup", () => {
    expect(closure).not.toContain("data/backup-actions.ts");
    expect(closure.filter((file) => file.startsWith("features/foods/"))).toEqual([]);
  });
});
