import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "@sinew/data";
import { describe, expect, it } from "vitest";

/**
 * Collections the web app owns without a bridge in `@sinew/data` (validated next to the screen). They travel as plain
 * records, so backup, restore and sync carry them; `packages/data/src/backup-every-collection.test.ts` proves it for
 * this same list (`WEB_OWNED_COLLECTION_NAMES`). Adding a collection to the app without listing it there is the bug
 * this test catches before the data of someone is silently left out of a backup.
 */
const WEB_OWNED = ["checkin_skips"];

const SRC = join(__dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });

describe("every collection name the app uses is known to backup and sync", () => {
  it("a constant that names a collection (snake_case with an underscore) is a bridge collection or listed as web-owned", () => {
    const known = new Set([...Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS), ...WEB_OWNED]);
    const found = new Set<string>();
    for (const file of sources(SRC)) {
      for (const match of readFileSync(file, "utf8").matchAll(/\bconst [A-Za-z_]+ = "([a-z]+(?:_[a-z]+)+)"/g)) found.add(match[1] as string);
    }
    expect(found.size).toBeGreaterThan(5);
    expect([...found].filter((name) => !known.has(name))).toEqual([]);
  });
});
