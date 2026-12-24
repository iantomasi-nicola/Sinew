// PWA and performance audit of the production build (apps/web/dist, served by `vite preview`).
// Lighthouse 13 no longer has a PWA category, so installability and the service worker are checked
// through the Chrome DevTools Protocol (Chrome's own installability verdict), the rest by Lighthouse (mobile).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { launch } from "chrome-launcher";
import lighthouse from "lighthouse";
import { median, medianScore } from "./median.ts";

const PORT = 4191;
const URL_UNDER_TEST = `http://localhost:${PORT}/`;
const THRESHOLDS = { performance: 0.85, accessibility: 0.95 } as const;
/** Lighthouse runs per audit: a score on a shared runner swings by 0.1 or more between identical runs, so the verdict is the median (as Lighthouse CI does). */
const RUNS = Number(process.env["AUDIT_RUNS"] ?? 5);
const METRICS = [
  ["first-contentful-paint", "FCP", "ms"],
  ["largest-contentful-paint", "LCP", "ms"],
  ["total-blocking-time", "TBT", "ms"],
  ["cumulative-layout-shift", "CLS", ""],
] as const;
const LOCAL_CHROMIUM = "/opt/pw-browsers/chromium";

/** Chrome binary: CHROME_PATH if set, otherwise the Playwright one used by the e2e tests. */
function chromePath(): string | undefined {
  const fromEnv = process.env["CHROME_PATH"];
  if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
  return existsSync(LOCAL_CHROMIUM) ? LOCAL_CHROMIUM : undefined;
}

async function waitForServer(url: string): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Preview server did not answer at ${url}`, { cause: lastError });
}

interface CdpMessage {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

/** Minimal CDP session over the browser's debugging WebSocket. */
async function openPage(port: number): Promise<{ send: (method: string, params?: object) => Promise<unknown>; close: () => void }> {
  // Right after launch Chrome may not list its first page yet: ask again for a few seconds before giving up.
  let page: { type: string; webSocketDebuggerUrl: string } | undefined;
  for (let attempt = 0; attempt < 40 && page === undefined; attempt++) {
    try {
      const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
      page = targets.find((t) => t.type === "page");
    } catch {
      // the debugging port is not open yet
    }
    if (page === undefined) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (page === undefined) throw new Error("No page target in Chrome");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error("CDP connection failed")), { once: true });
  });
  let nextId = 1;
  const pending = new Map<number, (message: CdpMessage) => void>();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as CdpMessage;
    if (message.id !== undefined) pending.get(message.id)?.(message);
  });
  const send = (method: string, params: object = {}): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, (message) => (message.error !== undefined ? reject(new Error(`${method}: ${message.error.message}`)) : resolve(message.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { send, close: () => socket.close() };
}

/** Failures of the PWA checks: installable per Chrome, and an active service worker controlling the page. */
async function checkPwa(port: number): Promise<string[]> {
  const failures: string[] = [];
  const page = await openPage(port);
  try {
    await page.send("Page.enable");
    await page.send("Page.navigate", { url: URL_UNDER_TEST });
    // The first load registers the worker; after it is active, a reload puts the page under its control.
    const ready = `navigator.serviceWorker.ready.then((r) => r.active !== null && r.active.state)`;
    const first = (await page.send("Runtime.evaluate", { expression: ready, awaitPromise: true, returnByValue: true })) as { result: { value?: unknown } };
    if (first.result.value === undefined || first.result.value === false) failures.push("service worker: no active worker after registration");
    await page.send("Page.reload");
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const controlled = (await page.send("Runtime.evaluate", { expression: "navigator.serviceWorker.controller !== null", returnByValue: true })) as { result: { value?: unknown } };
    if (controlled.result.value !== true) failures.push("service worker: the reloaded page is not controlled by it");
    const installability = (await page.send("Page.getInstallabilityErrors")) as { installabilityErrors: { errorId: string }[] };
    for (const error of installability.installabilityErrors) failures.push(`installability: ${error.errorId}`);
  } finally {
    page.close();
  }
  return failures;
}

async function main(): Promise<void> {
  const server = spawn("pnpm", ["--filter", "@sinew/web", "exec", "vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
  const binary = chromePath();
  const chrome = await launch({ ...(binary === undefined ? {} : { chromePath: binary }), chromeFlags: ["--headless", "--no-sandbox"] });
  const failures: string[] = [];
  try {
    await waitForServer(URL_UNDER_TEST);
    failures.push(...(await checkPwa(chrome.port)));
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const run = await lighthouse(URL_UNDER_TEST, { port: chrome.port, output: "json", logLevel: "error", onlyCategories: ["performance", "accessibility"] });
      if (run === undefined) throw new Error("Lighthouse returned no result");
      runs.push(run.lhr);
    }
    for (const [category, minimum] of Object.entries(THRESHOLDS)) {
      const scores = runs.map((lhr) => lhr.categories[category]?.score ?? null);
      const score = medianScore(scores);
      const ok = score !== null && score >= minimum;
      console.log(`${ok ? "ok  " : "FAIL"} ${category}: median ${score === null ? "n/a" : score.toFixed(2)} of ${RUNS} runs [${scores.map((s) => (s === null ? "n/a" : s.toFixed(2))).join(" ")}] (minimum ${minimum})`);
      if (category === "performance") {
        for (const [id, label, unit] of METRICS) {
          const values = runs.map((lhr) => lhr.audits[id]?.numericValue).filter((v): v is number => v !== undefined);
          if (values.length > 0) console.log(`       ${label}: median ${median(values).toFixed(unit === "" ? 3 : 0)}${unit}`);
        }
      }
      if (!ok) {
        failures.push(`${category}: median ${score ?? "n/a"} below ${minimum}`);
        const worst = runs[0];
        for (const ref of worst?.categories[category]?.auditRefs ?? []) {
          const audit = worst?.audits[ref.id];
          if (audit?.score !== null && audit?.score !== undefined && audit.score < 0.9 && ref.weight > 0) console.log(`       - ${ref.id}: ${audit.score} ${audit.displayValue ?? ""}`);
        }
      }
    }
    console.log(`${failures.some((f) => f.startsWith("installability") || f.startsWith("service worker")) ? "FAIL" : "ok  "} pwa: installable and service worker active`);
  } finally {
    await chrome.kill();
    server.kill();
  }
  if (failures.length > 0) {
    console.error(`PWA audit failed:\n${failures.map((f) => `  ${f}`).join("\n")}`);
    process.exit(1);
  }
}

await main();
