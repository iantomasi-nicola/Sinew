import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { headersFor, renderHeaders } from "../../build/headers";
import { AI_PROVIDER_INFO } from "../features/ai/services";
import { OFF_HOSTS } from "../features/foods/off/client";
import { FDC_HOST } from "../features/foods/reference/usda";
import { OPEN_PRICES_HOST } from "../features/nutrition/net";
import { ICU_API } from "../features/icu/client";
import { WEATHER_HOSTS } from "../features/weather/client";

const template = readFileSync(join(process.cwd(), "public", "_headers"), "utf8");
const PROJECT = "https://example-project.supabase.co";

function policy(url: string | undefined): ReadonlyMap<string, readonly string[]> {
  const text = headersFor(renderHeaders(template, url), "/foods").get("Content-Security-Policy") ?? "";
  return new Map(text.split(";").map((part) => part.trim().split(/\s+/)).map(([name = "", ...sources]) => [name, sources]));
}

describe("security headers", () => {
  it("runs only scripts and styles of the app: no inline code, no eval, no wildcard host", () => {
    const all = [...policy(PROJECT).values()].flat();
    expect(all).not.toContain("'unsafe-inline'");
    expect(all).not.toContain("'unsafe-eval'");
    expect(all.filter((source) => source.includes("*") || source === "https:" || source === "http:")).toEqual([]);
    expect(policy(PROJECT).get("script-src")).toEqual(["'self'"]);
    expect(policy(PROJECT).get("style-src")).toEqual(["'self'"]);
    for (const name of ["object-src", "frame-src", "frame-ancestors"]) expect(policy(PROJECT).get(name)).toEqual(["'none'"]);
  });

  it("talks to the hosts the clients use and to no other", () => {
    const used = [PROJECT, ...OFF_HOSTS, OPEN_PRICES_HOST, FDC_HOST, new URL(ICU_API).origin, ...WEATHER_HOSTS, ...Object.values(AI_PROVIDER_INFO).map((info) => new URL(info.host).origin)];
    expect([...(policy(PROJECT).get("connect-src") ?? [])].sort()).toEqual(["'self'", ...new Set(used)].sort());
  });

  it("allows one Supabase project, or none in a local-only build", () => {
    expect(policy(`${PROJECT}/rest/v1`).get("connect-src")).toContain(PROJECT);
    expect(policy("").get("connect-src")?.join(" ")).not.toContain("supabase");
    expect(policy(undefined).get("connect-src")?.join(" ")).not.toContain("{");
    expect(() => renderHeaders("/*\n  X: y", PROJECT)).toThrow();
  });

  it("gives the camera, Bluetooth and location to the app alone, and the worker file is always checked again", () => {
    const page = headersFor(renderHeaders(template, PROJECT), "/");
    expect(page.get("Permissions-Policy")).toContain("camera=(self), bluetooth=(self), microphone=(), geolocation=(self)");
    expect(page.get("X-Content-Type-Options")).toBe("nosniff");
    expect(page.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(page.has("Cache-Control")).toBe(false);
    expect(headersFor(renderHeaders(template, PROJECT), "/sw.js").get("Cache-Control")).toBe("no-cache");
  });
});
