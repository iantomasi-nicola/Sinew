// Performance budget: fails the build when the gzipped initial bundle grows past the limits.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const LIMITS = { js: 110 * 1024, css: 10 * 1024 };
const assets = join(import.meta.dirname, "..", "dist", "assets");
// Initial bundle: the files index.html loads (script, stylesheet, preloaded chunks); lazy route chunks are not counted.
const html = readFileSync(join(assets, "..", "index.html"), "utf8");
const initial = new Set([...html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)].map((m) => m[1]));
const totals = { js: 0, css: 0 };
for (const file of readdirSync(assets)) {
  const kind = file.endsWith(".js") ? "js" : file.endsWith(".css") ? "css" : null;
  if (kind !== null && initial.has(file)) totals[kind] += gzipSync(readFileSync(join(assets, file))).length;
}
let failed = false;
for (const [kind, limit] of Object.entries(LIMITS)) {
  const used = totals[kind];
  const ok = used <= limit;
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${kind}: ${(used / 1024).toFixed(1)} KB gzip (limit ${(limit / 1024).toFixed(0)} KB)`);
}
process.exit(failed ? 1 : 0);
