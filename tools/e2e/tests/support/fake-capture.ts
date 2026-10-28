import { expect, type BrowserContext, type Page } from "@playwright/test";
import { FAKE_CODE } from "./fake-camera";

/*
  Open Food Facts and the AI for the browser tests: both are answered by Playwright from invented data, and the key typed in
  Settings is invented. No personal data anywhere.
*/

export const KEY = "test-key-not-real-0123456789";

const PASTA_OFF = {
  code: FAKE_CODE,
  product_name: "Pasta di semola finta",
  brands: "Marca Finta",
  nutriments: { "energy-kcal_100g": 350, proteins_100g: 12, carbohydrates_100g: 72, fat_100g: 1.5 },
  product_quantity: 500,
};

export async function installFakeOff(context: BrowserContext, known: boolean): Promise<string[]> {
  const seen: string[] = [];
  await context.route(/^https:\/\/(world|search)\.openfoodfacts\.org\//, async (route) => {
    const url = new URL(route.request().url());
    seen.push(`${url.hostname}${url.pathname}`);
    const headers = { "access-control-allow-origin": "*", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const code = /\/api\/v2\/product\/(\d+)\.json$/.exec(url.pathname)?.[1];
    if (known && code === FAKE_CODE) return route.fulfill({ status: 200, headers, body: JSON.stringify({ status: 1, code, product: PASTA_OFF }) });
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ status: 0, status_verbose: "product not found" }) });
  });
  return seen;
}

export const LABEL_ANSWER = {
  visibility: { nutritionTable: "full", barcode: "unreadable", front: "visible" },
  name: { value: "Biscotti Frollini Finti", state: "read" },
  brand: { value: "Marca Finta", state: "read" },
  // A code the model got wrong: the one decoded on the device (the bars in the picture) must win.
  barcode: { value: "4006381333931", state: "read" },
  basis: { value: "g", state: "read" },
  packAmount: { value: 350, state: "read" },
  per100: {
    kcal: { value: 452, state: "read" },
    protein: { value: 7.1, state: "read" },
    carbs: { value: 71, state: "read" },
    fat: { value: 15.2, state: "read" },
    sugars: { value: 22, state: "read" },
    salt: { value: 0.5, state: "read" },
    fibre: { value: 2.1, state: "estimated" },
  },
  aisle: { value: "snacks", state: "estimated" },
  confidence: "high",
  reason: "the table is visible",
};

export interface FakeAi {
  /** The bodies of the requests the AI received. */
  readonly bodies: string[];
  /** The headers of the requests. */
  readonly keys: string[];
  /** While true the AI does not answer (to see the wait). */
  hold: boolean;
}

export async function installFakeAi(context: BrowserContext, answer: object = LABEL_ANSWER): Promise<FakeAi> {
  const fake: FakeAi = { bodies: [], keys: [], hold: false };
  await context.route(/^https:\/\/generativelanguage\.googleapis\.com\//, async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "x-goog-api-key, content-type", "content-type": "application/json" };
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "GET") return route.fulfill({ status: 200, headers, body: JSON.stringify({ models: [] }) });
    fake.bodies.push(request.postData() ?? "");
    fake.keys.push(request.headers()["x-goog-api-key"] ?? "");
    while (fake.hold) await new Promise((resolve) => setTimeout(resolve, 50));
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: `Ecco:\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`` }] } }], modelVersion: "gemini-fake-001" }) });
  });
  return fake;
}

export async function addKey(page: Page): Promise<void> {
  await page.goto("/settings");
  await page.getByText("Chiavi AI", { exact: true }).click();
  await page.getByLabel("Chiave", { exact: true }).fill(KEY);
  await page.getByRole("button", { name: "Salva la chiave" }).click();
  await expect(page.getByText("Chiave salvata su questo dispositivo.")).toBeVisible();
}
