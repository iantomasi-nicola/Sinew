import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
  A person must never read raw technical text: error codes ("stale", "invalid-record"), exception messages, storage
  errors. Catalog texts may not carry a {reason}, {message}, {detail}, {cause} or {error} placeholder, except the few
  listed below, where the value is something the person wrote or the AI said (a script line, a model's explanation)
  or is reviewed domain wording. And no screen may print the `message` of a failed load as it is.
*/

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function files(dir: string, test: (name: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(path, test);
    return test(entry.name) ? [path] : [];
  });
}

/** `file:key` pairs whose placeholder holds reviewed or user-made text, each with the reason. */
const ALLOWED = new Set([
  "features/import/messages.ts:report.failedBody", // the import report is an expert screen that names the collection and the cause
  "features/import/messages.ts:report.undoFailed", // same expert screen
  "features/workout/messages.ts:pick.issue", // a line of the script the person typed
  "features/workout/messages.ts:pick.startFailed", // reviewed domain reasons of the workout player
  "features/foods/aifill/messages.ts:ask.nomatch.reason", // the model's own explanation
  "features/foods/aifill/messages.ts:review.refChosen", // the model's own explanation
  "features/pantry/common-messages.ts:problem.unreadable", // reviewed data-quality line, shown in the details of a problem
  "features/pantry/common-messages.ts:problem.stock",
  "features/pantry/common-messages.ts:problem.price",
  "features/pantry/common-messages.ts:problem.total",
  "features/training/messages.ts:e.editRefused", // the validator's detail of the script being edited
  "features/mealplan/messages.ts:tg.unreadable", // the schema complaint about a saved setting, with the way out
  "features/mealplan/messages.ts:sh.unreadable",
]);

describe("no raw technical text for the person", () => {
  it("catalog texts carry no {reason} / {message} / {detail} / {cause} / {error} outside the reviewed list", () => {
    const found: string[] = [];
    for (const path of files(SRC, (n) => /(^|-)messages\.ts$/.test(n))) {
      const name = relative(SRC, path);
      for (const line of readFileSync(path, "utf8").split("\n")) {
        const match = /^\s*"([^"]+)":\s*".*\{(reason|message|detail|cause|error)\}/.exec(line);
        if (match !== null && !ALLOWED.has(`${name}:${match[1]}`)) found.push(`${name}:${match[1]}`);
      }
    }
    expect([...new Set(found)]).toEqual([]);
  });

  it("no screen prints the message of a failed load or an exception as it is", () => {
    const found: string[] = [];
    const pattern = /<ErrorState[^>]*>\s*\{(?:state|failed|error)\.(?:message|error\.message)\}|ErrorState title=\{failed\.message\}|state\.error\.message/;
    for (const path of files(SRC, (n) => n.endsWith(".tsx") && !n.endsWith(".test.tsx"))) {
      if (pattern.test(readFileSync(path, "utf8"))) found.push(relative(SRC, path));
    }
    expect(found).toEqual([]);
  });
});
