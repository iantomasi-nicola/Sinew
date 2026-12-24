import { describe, expect, it, vi } from "vitest";
import { fetchRecipePage, recipeFromHtml } from "./page";

const ld = (value: unknown): string => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

describe("recipeFromHtml", () => {
  it("takes the schema.org Recipe, alone, in a list or in a @graph, and keeps only the useful fields", () => {
    const recipe = { "@type": "Recipe", name: "Torta", recipeIngredient: ["200 g farina"], recipeInstructions: "Mescola.", author: "Nome Finto", image: "x.jpg" };
    for (const wrapped of [recipe, [recipe], { "@graph": [{ "@type": "WebSite" }, recipe] }, { ...recipe, "@type": ["Thing", "Recipe"] }]) {
      const found = recipeFromHtml(`<html>${ld(wrapped)}</html>`);
      expect(found?.kind).toBe("schema");
      expect(JSON.parse(found?.text ?? "{}")).toEqual({ name: "Torta", recipeIngredient: ["200 g farina"], recipeInstructions: "Mescola." });
    }
  });

  it("skips a broken block and a block that is not a recipe, then falls back to the visible text", () => {
    const body = "<p>Ingredienti: 200 g di farina, 3 uova e un pizzico di sale.</p><p>Procedimento: mescola tutto e cuoci per mezz'ora.</p>";
    const found = recipeFromHtml(`<html><head><title>x</title><style>p{color:red}</style><script type="application/ld+json">{broken</script>${ld({ "@type": "WebSite" })}</head><body>${body}<script>alert(1)</script></body></html>`);
    expect(found?.kind).toBe("text");
    expect(found?.text).toContain("200 g di farina");
    expect(found?.text).not.toContain("alert");
    expect(found?.text).not.toContain("color:red");
  });

  it("decodes entities and has nothing when the page is nearly empty", () => {
    expect(recipeFromHtml(`<body>${"Zucchero &amp; farina &#232; buono. ".repeat(5)}</body>`)?.text).toContain("Zucchero & farina è buono.");
    expect(recipeFromHtml("<html><body>ciao</body></html>")).toBeNull();
  });

  it("reads tags in any case, keeps line breaks and does not lose its place after letters that change length", () => {
    const found = recipeFromHtml(`<TITLE>x</TITLE><P>İİİ ${"parola ".repeat(20)}</P><SCRIPT>alert(1)</SCRIPT><p>fine</p>`);
    expect(found?.text.endsWith("\nfine")).toBe(true);
    expect(found?.text).not.toContain("alert");
  });

  it("answers quickly also on a page made to make it think: tags that never open or close, spaces, entities", () => {
    // Each of these took from tens of seconds to minutes with patterns that look ahead for the closing tag.
    for (const unit of ["<script ", "<script>", "<style>", "<svg><script type=application/ld+json>", "<", "<!--", " \t", "\n ", "&#", "&a", "<script type="]) {
      const started = performance.now();
      recipeFromHtml(unit.repeat(Math.ceil(2_000_000 / unit.length)));
      expect(performance.now() - started, unit).toBeLessThan(5_000);
    }
  });
});

describe("fetchRecipePage", () => {
  const page = `<html>${ld({ "@type": "Recipe", name: "Torta" })}</html>`;

  it("fetches the cleaned address without credentials or referrer and returns the host", async () => {
    const fetcher = vi.fn(async () => new Response(page));
    const read = await fetchRecipePage(fetcher as unknown as typeof fetch, "Ricette.Example.com/torta?utm_campaign=a&id=2");
    expect(read.ok && read.value.host).toBe("ricette.example.com");
    expect(fetcher).toHaveBeenCalledWith("https://ricette.example.com/torta?id=2", expect.objectContaining({ credentials: "omit", referrerPolicy: "no-referrer" }));
  });

  it("names what went wrong: a bad address, a refusal of the browser, an error status, a page with no recipe, a stop", async () => {
    const run = async (fetcher: () => Promise<Response>, link = "https://ricette.example.com/a", signal?: AbortSignal) => {
      const r = await fetchRecipePage(fetcher as unknown as typeof fetch, link, signal);
      return r.ok ? "ok" : r.error;
    };
    expect(await run(async () => new Response(page), "javascript:alert(1)")).toBe("unsupported-scheme");
    expect(await run(async () => new Response(page), "https://127.0.0.1/a")).toBe("ip-address");
    expect(await run(() => Promise.reject(new TypeError("Failed to fetch")))).toBe("blocked");
    expect(await run(async () => new Response("no", { status: 503 }))).toBe("not-ok");
    expect(await run(async () => new Response("<p>poco</p>"))).toBe("no-recipe");
    const stopped = new AbortController();
    stopped.abort();
    expect(await run(() => Promise.reject(new DOMException("aborted", "AbortError")), "https://ricette.example.com/a", stopped.signal)).toBe("aborted");
  });
});
