// Performance budget: fails the build when the gzipped initial bundle grows past the limits.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const LIMITS = { js: 110 * 1024, css: 10 * 1024 };
const assets = join(import.meta.dirname, "..", "dist", "assets");
// Initial bundle: what the first screen needs to paint: the files index.html loads (a small boot script, stylesheet), the app chunk
// that script starts once the launch screen has painted (`main`), and everything those import statically. Lazy route chunks are not counted.
const html = readFileSync(join(assets, "..", "index.html"), "utf8");
const initial = new Set([...html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)].map((m) => m[1]));
const files = readdirSync(assets);
const appChunk = files.find((file) => /^main-.*\.js$/.test(file));
if (appChunk === undefined) throw new Error("budget: the app chunk (main-*.js) is missing from dist/assets");
const seen = new Set();
const pending = [appChunk, ...[...initial].filter((file) => file.endsWith(".js"))];
while (pending.length > 0) {
  const file = pending.pop();
  if (file === undefined || seen.has(file)) continue;
  seen.add(file);
  initial.add(file);
  // Static imports (`from"./x.js"`, `import"./x.js"`) only: a dynamic `import("./x.js")` is a lazy chunk.
  for (const match of readFileSync(join(assets, file), "utf8").matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)) {
    if (match[1] !== undefined) pending.push(match[1]);
  }
}
const totals = { js: 0, css: 0 };
for (const file of files) {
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
