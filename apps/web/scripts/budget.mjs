// Performance budget: fails the build when the gzipped initial bundle grows past the limits.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";

const LIMITS = { js: 110 * 1024, css: 10 * 1024 };
// The whole first visit (shell, Today, local archive): how many scripts and how many KB. It was 60 small files once, and on a slow network
// the rounds of requests cost more than a second of the largest paint (docs/PERFORMANCE.md, SNW-2701).
const START_LIMITS = { files: 10, js: 260 * 1024 };
const assets = join(import.meta.dirname, "..", "dist", "assets");
// Initial bundle: what the first screen needs to paint: the files index.html loads (a small boot script, stylesheet), the app chunk
// that script starts once the launch screen has painted (`main`), and everything those import statically. Lazy route chunks are not counted.
const html = readFileSync(join(assets, "..", "index.html"), "utf8");
const initial = new Set([...html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)].map((m) => m[1]));
const files = readdirSync(assets);
const appChunk = files.find((file) => /^main-.*\.js$/.test(file));
if (appChunk === undefined) throw new Error("budget: the app chunk (main-*.js) is missing from dist/assets");
/** `roots` and everything they import statically (`from"./x.js"`, `import"./x.js"`); a dynamic `import("./x.js")` is a lazy chunk. */
function staticClosure(roots) {
  const seen = new Set();
  const pending = [...roots];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    for (const match of readFileSync(join(assets, file), "utf8").matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)) pending.push(match[1]);
  }
  return seen;
}
const entries = [...initial].filter((file) => file.endsWith(".js"));
for (const file of staticClosure([appChunk, ...entries])) initial.add(file);
// The boot script in index.html starts the app, the first screen and the data layer with `import()`.
const booted = entries.flatMap((file) => [...readFileSync(join(assets, file), "utf8").matchAll(/import\([`"]\.\/([^`"]+\.js)[`"]\)/g)].map((m) => m[1]));
if (!booted.includes(appChunk)) throw new Error("budget: the boot script does not start the app chunk");
const start = [...staticClosure([...entries, ...booted])];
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
const startSize = start.reduce((sum, file) => sum + gzipSync(readFileSync(join(assets, file))).length, 0);
const startOk = start.length <= START_LIMITS.files && startSize <= START_LIMITS.js;
failed ||= !startOk;
console.log(`${startOk ? "ok  " : "FAIL"} first visit: ${start.length} scripts, ${(startSize / 1024).toFixed(1)} KB gzip (limit ${START_LIMITS.files} scripts, ${(START_LIMITS.js / 1024).toFixed(0)} KB)`);
process.exit(failed ? 1 : 0);
