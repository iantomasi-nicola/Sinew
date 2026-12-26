/** The URL list of the whole app: every route declared in routes.tsx (and the feature route tables), parameterised ones through SAMPLES. Shared by the specs that must visit every screen. */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ids } from "./kitchen-backup";

const here = dirname(fileURLToPath(import.meta.url));
const WEB = join(here, "../../../../apps/web/src");

/** Sample URLs for the routes that are not plain pages (parameters, or one entry that serves a whole group of screens). */
const SAMPLES: Readonly<Record<string, readonly string[]>> = {
  "/pantry/:foodId": [`/pantry/${ids.pasta}`],
  "/progress/:screen/*": ["/progress/photos", "/progress/journal", "/progress/wellbeing", "/progress/soreness", "/progress/insights", "/progress/insights?area=body&days=28", "/progress/insights/recap", "/progress/insights/recap?days=7", "/progress/health", "/progress/no-such-screen"],
  "/intervals/activities/:id": ["/intervals/activities/not-a-session"],
  "/intervals/activities/:id/similar": ["/intervals/activities/not-a-session/similar"],
  "/gear/*": ["/gear", "/gear/new", "/gear/assign"],
  "/assistant/*": ["/assistant", "/assistant/not-an-answer"],
  "/weather/*": ["/weather", "/weather/place"],
  "/import/*": ["/import"],
  "/meals/*": ["/meals/spending", "/meals/prices", "/meals/micros", `/meals/micros/${ids.eggs}`, "/meals/fueling", "/meals/supplements", "/meals/reminders", "/meals/optimize"],
  "/settings/*": ["/settings/import/quarantine", "/settings/gestures", "/settings/ai", "/settings/usda", "/settings/keys", "/settings/restore", "/settings/history", "/settings/history/sandbox/00000000-0000-4000-8000-000000000001"],
  "/foods/*": ["/foods", "/foods/new", `/foods/${ids.eggs}`, "/foods/off", "/foods/photo", "/foods/dish", "/foods/usda"],
  "/recipes/*": ["/recipes", "/recipes/new", "/recipes/import"],
  "/training/*": ["/training", "/training/new", "/training/log", "/training/records"],
  "*": ["/no-such-page"],
};

/** The paths declared in routes.tsx and in the route tables of the features, as written there. */
function declaredPaths(): string[] {
  const files = [join(WEB, "routes.tsx")];
  const features = join(WEB, "features");
  for (const dir of readdirSync(features)) {
    for (const name of ["routes.ts", "routes.tsx"]) {
      try {
        readFileSync(join(features, dir, name));
        files.push(join(features, dir, name));
      } catch {
        // This feature has no route table of its own.
      }
    }
  }
  const found = new Set<string>();
  for (const file of files) {
    for (const match of readFileSync(file, "utf8").matchAll(/path:\s*"([^"]+)"/g)) found.add(match[1] ?? "");
    // The foods table spells its two groups as an array of strings.
    for (const match of readFileSync(file, "utf8").matchAll(/\["(\/[^\]]*)\]\.map/g)) for (const p of (match[1] ?? "").split(/",\s*"/)) found.add(p.replace(/"/g, ""));
  }
  return [...found].filter((p) => p !== "");
}

export function urls(): string[] {
  const out: string[] = [];
  for (const path of declaredPaths()) {
    const samples = SAMPLES[path];
    if (samples !== undefined) out.push(...samples);
    else if (path.includes(":") || path.includes("*")) throw new Error(`consistency.spec.ts: route «${path}» needs sample URLs in SAMPLES`);
    else out.push(path);
  }
  return [...new Set(out)];
}
