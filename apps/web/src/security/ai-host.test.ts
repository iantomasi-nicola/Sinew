import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { connectSources, renderHeaders } from "../../build/headers";
import { AI_PROVIDER_INFO } from "../features/ai/services";
import { aiHostsClosed, closeHosts, narrowedSources } from "./ai-host";

const sources = connectSources(renderHeaders(readFileSync(join(process.cwd(), "public", "_headers"), "utf8"), "https://example-project.supabase.co"));
const HOST = AI_PROVIDER_INFO.gemini.host;
const KEYED = { [AI_PROVIDER_INFO.gemini.secret]: "test-key-not-real-0123456789" };

beforeEach(() => document.head.replaceChildren());

describe("the host of the AI service", () => {
  it("is closed without a key, and it is the only one taken away", () => {
    expect(sources).toContain(HOST);
    expect(narrowedSources(sources, {})).toEqual(sources.filter((s) => s !== HOST));
    expect(narrowedSources(sources, { [AI_PROVIDER_INFO.gemini.secret]: "  " })).not.toContain(HOST);
  });

  it("stays open with a key", () => {
    expect(narrowedSources(sources, KEYED)).toBeNull();
    closeHosts(document, sources, KEYED);
    expect(aiHostsClosed(document)).toBe(false);
  });

  it("closes once, with a policy that only narrows connect-src", () => {
    closeHosts(document, sources, {});
    closeHosts(document, sources, {});
    const metas = document.head.querySelectorAll("meta");
    expect(metas).toHaveLength(1);
    expect(metas[0]?.httpEquiv).toBe("Content-Security-Policy");
    expect(metas[0]?.content).toMatch(/^connect-src 'self' https:\/\/example-project\.supabase\.co /);
    expect(metas[0]?.content).not.toContain(HOST);
    expect(aiHostsClosed(document)).toBe(true);
  });
});
