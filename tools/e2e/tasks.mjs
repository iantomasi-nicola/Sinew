// scratch: native main-thread CPU (thread time) per task, N runs, proxy TBT = sum(max(0, K*cpu-50)), K = CPU slowdown (4) x runner factor.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const port = process.env.PORT ?? "5101"; const N = +(process.env.N ?? 5); const K = +(process.env.K ?? 8); const verbose = process.env.V === "1";
const route = process.env.ROUTE ?? "/";
const b = await chromium.launch(); const f = "/tmp/claude-0/s/833738304594/scratchpad/t2.json"; const res = [];
for (let r = 0; r < N; r++) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 823 }, serviceWorkers: "block" }); const p = await ctx.newPage();
  await b.startTracing(p, { categories: ["devtools.timeline", "v8", "disabled-by-default-devtools.timeline"], path: f });
  await p.goto(`http://localhost:${port}${route}`, { waitUntil: "load" }); await p.waitForTimeout(3500); await b.stopTracing(); await ctx.close();
  const ev = JSON.parse(readFileSync(f, "utf8")).traceEvents; const tid = ev.find((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain").tid;
  const m = ev.filter((e) => e.tid === tid && e.ph === "X" && e.tdur !== undefined); const t0 = Math.min(...m.map((e) => e.ts));
  const tasks = m.filter((e) => e.name === "RunTask");
  const tbt = tasks.reduce((a, t) => a + Math.max(0, (K * t.tdur) / 1000 - 50), 0); const cpu = tasks.reduce((a, t) => a + t.tdur / 1000, 0);
  const top = [...tasks].sort((a, b) => b.tdur - a.tdur).slice(0, 4).map((t) => (t.tdur / 1000).toFixed(0));
  res.push({ tbt, cpu, top });
  if (verbose && r === N - 1) for (const t of tasks.filter((t) => t.tdur > 3000)) { const kids = m.filter((e) => e !== t && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur && e.name !== "RunTask" && e.tdur > 2500).sort((a, b) => b.tdur - a.tdur).slice(0, 3).map((e) => `${e.name}${e.args?.data?.url ? "(" + e.args.data.url.replace(/.*assets\//, "").replace(/-[\w-]{8}\.js/, "") + ")" : ""}:${(e.tdur / 1000) | 0}`); console.log(`  ${(((t.ts - t0) / 1000) | 0)}ms cpu ${(t.tdur / 1000) | 0}  ${kids.join(" ")}`); }
}
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ")[0]} | TBT@${K}x median ${med(res.map((x) => x.tbt)).toFixed(0)} (all: ${res.map((x) => x.tbt.toFixed(0)).join(",")}) | main CPU ms median ${med(res.map((x) => x.cpu)).toFixed(0)} | biggest tasks ${res.map((x) => x.top[0]).join(",")}`);
await b.close();
