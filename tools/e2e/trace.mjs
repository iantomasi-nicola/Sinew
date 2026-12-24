import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
const port = process.env.PORT ?? "5101"; const RUNS = +(process.env.RUNS ?? 3); const out = process.env.OUT;
const b = await chromium.launch(); const sums = {}; const loads=[];
const add = (k, v) => (sums[k] = (sums[k] ?? 0) + v / RUNS);
for (let r = 0; r < RUNS; r++) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 823 }, serviceWorkers: "block" }); const p = await ctx.newPage();
  await b.startTracing(p, { categories: ["devtools.timeline", "v8", "disabled-by-default-devtools.timeline"], path: "/tmp/claude-0/s/833738304594/scratchpad/t.json" });
  const c = await ctx.newCDPSession(p); await c.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await p.goto(`http://localhost:${port}/`, { waitUntil: "load" }); await p.waitForTimeout(3500);
  await b.stopTracing(); await ctx.close();
  const ev = JSON.parse(readFileSync("/tmp/claude-0/s/833738304594/scratchpad/t.json", "utf8")).traceEvents;
  const tid = ev.find((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain" )?.tid; 
  const main = ev.filter((e) => e.tid === tid && e.ph === "X");
  const nm = (n) => main.filter((e) => e.name === n);
  const url = (e) => (e.args?.data?.url ?? e.args?.data?.fileName ?? "").replace(/.*\/assets\//, "").replace(/-[\w-]{8}\.js$/, "");
  for (const e of nm("v8.evaluateModule")) add("eval:" + url(e), e.dur / 1000);
  for (const e of nm("v8.compileModule")) add("compile:" + url(e), e.dur / 1000);
  for (const e of nm("v8.produceCache")) add("cache", e.dur / 1000);
  // tasks > 50ms
  const tasks = nm("RunTask").filter((e) => e.dur > 50000); add("longtask_count", tasks.length * 1000); add("TBT_est", tasks.reduce((a, e) => a + e.dur / 1000 - 50, 0));
  for (const n of ["v8.callFunction","v8.produceModuleCache","FunctionCall", "Layout", "UpdateLayoutTree", "Paint", "RunMicrotasks", "MinorGC", "MajorGC", "ParseHTML","TimerFire","FireIdleCallback"]) add(n, nm(n).reduce((a, e) => a + e.dur / 1000, 0));
}
const o = Object.entries(sums).filter(([, v]) => v >= 3).sort((a, b) => b[1] - a[1]);
for (const [k, v] of o) console.log(v.toFixed(0).padStart(6), k);
if (out) writeFileSync(out, JSON.stringify(sums));
await b.close();
