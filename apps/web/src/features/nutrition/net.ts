import { offNetworkError, readOffMicros, readOpenPrices, type OffError, type OffHttpResponse, type OpenPrices } from "@sinew/data";
import { err, ok, type Currency, type FoodMicros, type Result } from "@sinew/domain";
import { MEGABYTE, readTextUpTo } from "../../net/read-text";

/*
  The two questions Nutrition asks the network, both to the Open Food Facts project and both about one barcode, only when the person
  taps: the prices other people recorded and the vitamins and minerals on the label. No cookie, no key, nothing about the person.
*/

export const OPEN_PRICES_HOST = "https://prices.openfoodfacts.org";
const OFF = "https://world.openfoodfacts.org";
const TIMEOUT_MS = 10_000;
const PAGE_SIZE = 30;

async function get(url: string, fetcher: typeof fetch): Promise<Result<OffHttpResponse, OffError>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetcher(url, { credentials: "omit", signal: controller.signal, headers: { accept: "application/json" } });
    return ok({ status: response.status, text: (await readTextUpTo(response, MEGABYTE)) ?? "", retryAfter: response.headers.get("retry-after") });
  } catch (cause) {
    return err(offNetworkError(cause instanceof Error ? cause.message : undefined));
  } finally {
    clearTimeout(timer);
  }
}

const browserFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

export async function fetchOpenPrices(barcode: string, currency: Currency, fetcher: typeof fetch = browserFetch): Promise<Result<OpenPrices, OffError>> {
  const answer = await get(`${OPEN_PRICES_HOST}/api/v1/prices?product_code=${encodeURIComponent(barcode)}&currency=${currency}&order_by=-date&size=${String(PAGE_SIZE)}`, fetcher);
  return answer.ok ? readOpenPrices(answer.value, currency) : answer;
}

export async function fetchOffMicros(barcode: string, foodId: string, fetcher: typeof fetch = browserFetch): Promise<Result<FoodMicros | null, OffError>> {
  const answer = await get(`${OFF}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=nutriments`, fetcher);
  return answer.ok ? readOffMicros(answer.value, foodId) : answer;
}
