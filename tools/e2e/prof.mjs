import { chromium } from "@playwright/test";
const port = process.env.PORT ?? "5101"; const RUNS = +(process.env.RUNS ?? 3);
const b = await chromium.launch();
const agg = new Map(); const fnAgg = new Map(); let lt = [], nreq = [], bytes = [], tot=[];
for (let r = 0; r < RUNS; r++) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 823 }, serviceWorkers: "block" });
  const p = await ctx.newPage(); const c = await ctx.newCDPSession(p);
  await c.send("Profiler.enable"); await c.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await c.send("Profiler.setSamplingInterval", { interval: 250 }); await c.send("Profiler.start");
  await p.addInitScript(() => { window.__lt = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ type: "longtask", buffered: true }); });
  let n = 0, by = 0; p.on("response", async (x) => { n++; try { by += (await x.body()).length; } catch {} });
  await p.goto(`http://localhost:${port}/`, { waitUntil: "load" });
  await p.waitForSelector("main, [role=main], h1", { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(3000);
  const prof = (await c.send("Profiler.stop")).profile; const byId = new Map(prof.nodes.map((n) => [n.id, n]));
  let busy = 0;
  prof.samples.forEach((id, i) => { const nd = byId.get(id); const name = nd.callFrame.functionName; if (name === "(idle)") return; const u = (nd.callFrame.url || name || "(native)").replace(/.*\/assets\//, "").replace(/^(.*)-[\w-]{8}\.js$/, "$1"); const ms = prof.timeDeltas[i] / 1000 / RUNS; agg.set(u, (agg.get(u) ?? 0) + ms); if (name!=="(program)"&&name!=="(garbage collector)") {const k=u+" :: "+(name||"(anon)"); fnAgg.set(k,(fnAgg.get(k)??0)+ms);} busy += ms; });
  const l = await p.evaluate(() => window.__lt); lt.push(l); nreq.push(n); bytes.push(by); tot.push(busy*RUNS);
  await ctx.close();
}
console.log("requests", nreq.join(","), "bytes", bytes.join(","));
console.log("longtasks (start,dur) per run:", JSON.stringify(lt));
console.log("CPU ms @4x by script (mean per run, non-idle):"); [...agg].sort((a, b) => b[1] - a[1]).slice(0, 14).forEach(([k, v]) => console.log(v.toFixed(0).padStart(6), k));
console.log("top functions:"); [...fnAgg].sort((a, b) => b[1] - a[1]).slice(0, 14).forEach(([k, v]) => console.log(v.toFixed(0).padStart(6), k));
await b.close();
