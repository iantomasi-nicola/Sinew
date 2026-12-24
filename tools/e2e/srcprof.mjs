import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const dir = process.env.DIR, port = process.env.PORT ?? "5102", RUNS = +(process.env.RUNS ?? 3);
const b = await chromium.launch(); const agg = new Map(); const maps = new Map();
const srcOf = (url, line) => { // line is 1-based line in generated file; map to first segment of that line
  const file = url.replace(/.*\/assets\//, ""); if (!file.endsWith(".js")) return file;
  let m = maps.get(file); if (!m) { const raw = JSON.parse(readFileSync(`${dir}/assets/${file}.map`, "utf8")); m = { raw, lines: null }; maps.set(file, m); }
  return m;
};
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
const { TraceMap, originalPositionFor } = require(process.env.TM);
const tms = new Map();
const gen = new Map(); const orig = (url, line) => { const file = url.replace(/.*\/assets\//, ""); let t = tms.get(file); if (!t) { try { t = new TraceMap(JSON.parse(readFileSync(`${dir}/assets/${file}.map`, "utf8"))); } catch { t = null; } tms.set(file, t); } if (!t) return file; let L = gen.get(file); if (!L) { L = readFileSync(`${dir}/assets/${file}`, "utf8").split("\n"); gen.set(file, L); } const col = (L[line - 1] ?? "").search(/\S/); const o = originalPositionFor(t, { line, column: Math.max(col, 0) }); return (o.source ?? file).replace(/.*node_modules\/(\.pnpm\/)?/, "nm:").replace(/^(\.\.\/)+/, "").replace(/.*Sinew\/\.claude\/worktrees\/[^/]+\//, ""); };
for (let r = 0; r < RUNS; r++) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 823 }, serviceWorkers: "block" }); const p = await ctx.newPage(); const c = await ctx.newCDPSession(p);
  await c.send("Profiler.enable"); await c.send("Profiler.setSamplingInterval", { interval: 100 }); await c.send("Profiler.start");
  await p.goto(`http://localhost:${port}/`, { waitUntil: "load" }); await p.waitForTimeout(3000);
  const prof = (await c.send("Profiler.stop")).profile; await ctx.close();
  for (const n of prof.nodes) { const dt = (n.positionTicks ?? []); const url = n.callFrame.url; if (!url.includes("/assets/")) { const k = "(" + (n.callFrame.functionName || "native") + ")"; if (k === "(idle)") continue; const t = (n.hitCount * (prof.endTime - prof.startTime)) / prof.samples.length / 1000 / RUNS; agg.set(k, (agg.get(k) ?? 0) + t); continue; }
    const per = (prof.endTime - prof.startTime) / prof.samples.length / 1000 / RUNS;
    for (const pt of dt) { const k = orig(url, pt.line); agg.set(k, (agg.get(k) ?? 0) + pt.ticks * per); } }
}
const top = [...agg].sort((a, b) => b[1] - a[1]).slice(0, +(process.env.TOP ?? 30)); for (const [k, v] of top) console.log(v.toFixed(1).padStart(7), k);
await b.close();
