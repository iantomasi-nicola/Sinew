import { chromium } from "@playwright/test";
const b = await chromium.launch(); const ctx = await b.newContext({ viewport:{width:412,height:823}, serviceWorkers:"block"}); const p = await ctx.newPage();
const c = await ctx.newCDPSession(p); await c.send("Emulation.setCPUThrottlingRate",{rate:4});
await p.addInitScript(()=>{ window.__i=[]; for (const k of ["DateTimeFormat","NumberFormat","PluralRules","Collator","RelativeTimeFormat","ListFormat"]) { const O=Intl[k]; Intl[k]=new Proxy(O,{construct(t,a,nt){const s=performance.now(); const r=Reflect.construct(t,a,nt); window.__i.push([k,JSON.stringify(a),+(performance.now()-s).toFixed(1), Math.round(s)]); return r;}}); } });
await p.goto("http://localhost:5101/",{waitUntil:"load"}); await p.waitForTimeout(3000);
const r = await p.evaluate(()=>window.__i); let sum=0; for(const x of r){sum+=x[2]; console.log(x.join(" | "));} console.log("total ms",sum.toFixed(0),"n",r.length);
await b.close();
