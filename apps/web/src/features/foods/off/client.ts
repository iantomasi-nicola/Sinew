import {
  DEFAULT_MAX_CACHE_ENTRIES,
  OFF_TTL_MS,
  cacheLookup,
  cachePut,
  isTransientOffError,
  offHttpError,
  offNetworkError,
  offProductKey,
  offSearchKey,
  readOffProductResponse,
  readOffSearchResponse,
  type OffCacheEntry,
  type OffError,
  type OffHttpResponse,
  type OffSearchResult,
} from "@sinew/data";
import { err, ok, type OffProduct, type Result } from "@sinew/domain";
import { MEGABYTE, readTextUpTo } from "../../../net/read-text";

/*
  Open Food Facts from the browser. Two small layers, both replaceable:
    - `createFetchOffClient` asks the network and reads the answer through the schemas of `@sinew/data`;
    - `withOffCache` remembers answers for a while (session memory: the local-only `off_cache` collection does not exist yet),
      shows an old answer when the network fails, and stops asking for a minute after the service says «slow down».
  Screens depend on the `OffClient` port only, so tests hand them a fake and never touch the network.
*/

export type OffLanguage = "it" | "en";

/** `stale` is true when the answer is an older one shown because the service could not be reached. */
export type OffAnswer<T> = Result<{ readonly data: T; readonly stale: boolean }, OffError>;

export interface OffClient {
  /** `code` is a barcode already normalised with `normalizeBarcode`. A product OFF does not have is the `not-found` error. */
  product(code: string, language: OffLanguage): Promise<OffAnswer<OffProduct>>;
  search(query: string, language: OffLanguage): Promise<OffAnswer<OffSearchResult>>;
}

// ---------------------------------------------------------------- network

const FIELDS = ["code", "product_name", "product_name_it", "product_name_en", "brands", "nutriments", "serving_quantity", "product_quantity", "product_quantity_unit", "quantity", "nutriscore_grade", "countries_tags", "nova_group", "additives_tags", "image_front_small_url", "image_front_url", "image_url"].join(",");
const WORLD = "https://world.openfoodfacts.org";
const SEARCH = "https://search.openfoodfacts.org";
export const OFF_HOSTS = [WORLD, SEARCH] as const;
const PAGE_SIZE = 20;
const DEFAULT_TIMEOUT_MS = 8000;
/** A page of results with the fields asked for is well under a megabyte. */
const MAX_ANSWER_BYTES = 8 * MEGABYTE;

export interface FetchOffDeps {
  readonly fetch: typeof fetch;
  readonly timeoutMs?: number;
}

export function createFetchOffClient(deps: FetchOffDeps): OffClient {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function get(url: string): Promise<Result<OffHttpResponse, OffError>> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const response = await deps.fetch(url, { credentials: "omit", signal: controller.signal, headers: { accept: "application/json" } });
      return ok({ status: response.status, text: (await readTextUpTo(response, MAX_ANSWER_BYTES)) ?? "", retryAfter: response.headers.get("retry-after") });
    } catch (cause) {
      return err(offNetworkError(timedOut ? "timeout" : cause instanceof Error ? cause.message : undefined));
    } finally {
      clearTimeout(timer);
    }
  }

  async function searchBy(primary: string, fallback: string, language: OffLanguage): Promise<Result<OffSearchResult, OffError>> {
    const first = await get(primary);
    const read = first.ok ? readOffSearchResponse(first.value, { language }) : first;
    if (read.ok) return read;
    // The newer search service is the first choice; the classic one answers when it is down.
    const second = await get(fallback);
    return second.ok ? readOffSearchResponse(second.value, { language }) : second;
  }

  return {
    async product(code, language) {
      const response = await get(`${WORLD}/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`);
      const read = response.ok ? readOffProductResponse(response.value, { language }) : response;
      return read.ok ? ok({ data: read.value, stale: false }) : read;
    },
    async search(query, language) {
      const q = encodeURIComponent(query.trim());
      const found = await searchBy(
        `${SEARCH}/search?q=${q}&langs=it,en&page_size=${PAGE_SIZE}&fields=${FIELDS}`,
        `${WORLD}/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=${PAGE_SIZE}&fields=${FIELDS}`,
        language,
      );
      return found.ok ? ok({ data: found.value, stale: false }) : found;
    },
  };
}

// ---------------------------------------------------------------- memory of what was asked

export interface OffCacheDeps {
  /** Device time, epoch ms. */
  readonly now: () => number;
  readonly maxEntries?: number;
  /** How long to stay quiet after «slow down» or a server error when the service gives no time. */
  readonly pauseMs?: number;
}

const DEFAULT_PAUSE_MS = 60_000;

export function withOffCache(inner: OffClient, deps: OffCacheDeps): OffClient {
  const maxEntries = deps.maxEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  // The product name depends on the language, so each language keeps its own memory.
  const memory: Record<OffLanguage, readonly OffCacheEntry[]> = { it: [], en: [] };
  let pause: { readonly until: number; readonly error: OffError } | null = null;

  const remember = (language: OffLanguage, entry: OffCacheEntry): void => {
    memory[language] = cachePut(memory[language], entry, maxEntries).entries;
  };

  function startPause(error: OffError): void {
    if (error.kind !== "rate-limited" && error.kind !== "server") return;
    const wait = error.kind === "rate-limited" && error.retryAfterSeconds !== null ? error.retryAfterSeconds * 1000 : (deps.pauseMs ?? DEFAULT_PAUSE_MS);
    pause = { until: deps.now() + wait, error };
  }

  const paused = (): OffError | null => (pause !== null && deps.now() < pause.until ? pause.error : null);

  return {
    async product(code, language) {
      const key = offProductKey(code);
      if (!key.ok) return inner.product(code, language);
      const now = deps.now();
      const hit = cacheLookup(memory[language], key.value, now, OFF_TTL_MS.product);
      if (hit.state === "fresh" && hit.entry.value.kind === "product") return ok({ data: hit.entry.value.product, stale: false });
      const noProduct = cacheLookup(memory[language], key.value, now, OFF_TTL_MS.notFound);
      if (noProduct.state === "fresh" && noProduct.entry.value.kind === "not-found") return err(offHttpError(404));
      const old = hit.state === "miss" ? null : hit.entry.value.kind === "product" ? hit.entry.value.product : null;
      const waiting = paused();
      if (waiting !== null) return old !== null ? ok({ data: old, stale: true }) : err(waiting);

      const answer = await inner.product(code, language);
      if (answer.ok) {
        remember(language, { key: key.value, fetchedAt: deps.now(), value: { kind: "product", product: answer.value.data } });
        return answer;
      }
      if (answer.error.kind === "not-found") remember(language, { key: key.value, fetchedAt: deps.now(), value: { kind: "not-found" } });
      if (isTransientOffError(answer.error)) {
        startPause(answer.error);
        if (old !== null) return ok({ data: old, stale: true });
      }
      return answer;
    },

    async search(query, language) {
      const key = offSearchKey(query);
      if (key === null) return ok({ data: { products: [], skipped: 0 }, stale: false });
      const hit = cacheLookup(memory[language], key, deps.now(), OFF_TTL_MS.search);
      const cached = hit.state === "miss" || hit.entry.value.kind !== "search" ? null : hit.entry.value.products;
      if (hit.state === "fresh" && cached !== null) return ok({ data: { products: cached, skipped: 0 }, stale: false });
      const waiting = paused();
      if (waiting !== null) return cached !== null ? ok({ data: { products: cached, skipped: 0 }, stale: true }) : err(waiting);

      const answer = await inner.search(query, language);
      if (answer.ok) {
        const at = deps.now();
        remember(language, { key, fetchedAt: at, value: { kind: "search", products: answer.value.data.products } });
        // The search service does not give the countries nor the total carbohydrates, so a result is kept only as an old answer
        // (epoch 0 is always expired): opening it asks the product service once, and shows this one only if that fails.
        for (const product of answer.value.data.products) {
          const productKey = offProductKey(product.code);
          if (productKey.ok) remember(language, { key: productKey.value, fetchedAt: 0, value: { kind: "product", product } });
        }
        return answer;
      }
      if (isTransientOffError(answer.error)) {
        startPause(answer.error);
        if (cached !== null) return ok({ data: { products: cached, skipped: 0 }, stale: true });
      }
      return answer;
    },
  };
}
