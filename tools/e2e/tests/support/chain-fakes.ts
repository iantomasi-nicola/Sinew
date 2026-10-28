import type { BrowserContext, Page } from "@playwright/test";

/*
  The two outside services of the chain test, answered by Playwright from SYNTHETIC data. Nothing here is real: the products,
  the athlete id and the key are invented, and a request to any other host would be a failure (the test collects them).
*/

/** The calendar day `offset` days from today in this machine's time zone, which is also the browser's (as the app reads it). */
export function dayAt(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- Open Food Facts

export interface OffProduct {
  readonly code: string;
  readonly name: string;
  readonly query: string;
  readonly body: Record<string, unknown>;
}

/** Pasta: fibre is not in the source (null), a pack of 500 g. 350 kcal, 12 P, 72 C, 1,5 F per 100 g. */
export const PASTA = {
  code: "8001234567897",
  name: "Pasta di semola finta",
  query: "pasta",
  body: {
    code: "8001234567897",
    product_name: "Pasta di semola finta",
    brands: "Marca Finta",
    nutriments: { "energy-kcal_100g": 350, proteins_100g: 12, carbohydrates_100g: 72, fat_100g: 1.5, sugars_100g: 3, "saturated-fat_100g": 0.3, salt_100g: 0.01 },
    product_quantity: 500,
  },
} as const satisfies OffProduct;

/** Sauce: everything known, a pack of 400 g. 50 kcal, 1,5 P, 8 C, 1,5 F per 100 g. */
export const SUGO = {
  code: "8007654321019",
  name: "Sugo al basilico finto",
  query: "sugo",
  body: {
    code: "8007654321019",
    product_name: "Sugo al basilico finto",
    brands: "Marca Finta",
    nutriments: { "energy-kcal_100g": 50, proteins_100g: 1.5, carbohydrates_100g: 8, fat_100g: 1.5, fiber_100g: 1.5, sugars_100g: 6, "saturated-fat_100g": 0.2, salt_100g: 0.8 },
    product_quantity: 400,
  },
} as const satisfies OffProduct;

/** Cheese: FAT is not in the source (null, never zero), a pack of 150 g. 400 kcal, 33 P, 0,5 C per 100 g. */
export const GRANA = {
  code: "8007654321026",
  name: "Grana grattugiato finto",
  query: "grana",
  body: {
    code: "8007654321026",
    product_name: "Grana grattugiato finto",
    brands: "Marca Finta",
    nutriments: { "energy-kcal_100g": 400, proteins_100g: 33, carbohydrates_100g: 0.5 },
    product_quantity: 150,
  },
} as const satisfies OffProduct;

const PRODUCTS: readonly OffProduct[] = [PASTA, SUGO, GRANA];

/** Answers the Open Food Facts hosts from the three invented products above. Returns the addresses asked, in order. */
export async function installFakeOff(context: BrowserContext): Promise<string[]> {
  const seen: string[] = [];
  await context.route(/^https:\/\/(world|search)\.openfoodfacts\.org\//, async (route) => {
    const url = new URL(route.request().url());
    seen.push(`${route.request().method()} ${url.hostname}${url.pathname}`);
    const headers = { "access-control-allow-origin": "*", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.hostname === "search.openfoodfacts.org") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ hits: PRODUCTS.filter((p) => q.includes(p.query)).map((p) => p.body) }) });
    }
    const code = /\/api\/v2\/product\/(\d+)\.json$/.exec(url.pathname)?.[1];
    const found = PRODUCTS.find((p) => p.code === code);
    if (found !== undefined) return route.fulfill({ status: 200, headers, body: JSON.stringify({ status: 1, code, product: found.body }) });
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ status: 0, status_verbose: "product not found" }) });
  });
  return seen;
}

// ---------------------------------------------------------------- intervals.icu

export const ATHLETE = "i424242";
/** Not valid anywhere: invented for this test. */
export const KEY = "testkey-0000-synthetic";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,accept,content-type", "access-control-allow-methods": "GET" };

export interface IcuRequest {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
}

/** What intervals.icu "has": three wellness days with a weight, one run with the device's calories, one planned workout. */
function icuAnswers(): Record<string, unknown> {
  return {
    events: [{ id: 9001, category: "WORKOUT", start_date_local: `${dayAt(2)}T07:00:00`, type: "Run", name: "Easy run", description: "- 30m Z2", moving_time: 1800 }],
    activities: [{ id: "i1001", start_date_local: `${dayAt(-1)}T07:00:00`, type: "Run", name: "Morning run", moving_time: 3000, distance: 9000, calories: 600, source: "GARMIN_CONNECT" }],
    wellness: [
      // The same day as a typed weigh-in (72,0): the typed one must win.
      { id: dayAt(-1), weight: 71, steps: 9000, restingHR: 52 },
      // A day with no typed weight: it joins the trend.
      { id: dayAt(-2), weight: 72.6, steps: 7000 },
      // A day the person types a weight for AFTER this one was read: the typed one must win then too.
      { id: dayAt(-4), weight: 72.3 },
    ],
  };
}

/** Answers intervals.icu from invented data, remembering every request that reached it (all of them must be GET). */
export async function installFakeIcu(page: Page): Promise<IcuRequest[]> {
  const seen: IcuRequest[] = [];
  const answers = icuAnswers();
  await page.route("https://intervals.icu/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    seen.push({ method: request.method(), url: request.url(), authorization: request.headers()["authorization"] });
    const endpoint = new URL(request.url()).pathname.split("/").at(-1) ?? "";
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(answers[endpoint] ?? []) });
  });
  return seen;
}
