import { expect, type BrowserContext, type Page, type Route } from "@playwright/test";
import { liveNowMs, nowMs } from "./clock";
import { FakeCloud } from "../../../../apps/web/src/test-support/fake-cloud";

/*
  The browser tests never reach a real Supabase project. Every request the app makes to a *.supabase.co host is
  answered here, from memory: the sign-in endpoint of the auth service and the two sync functions. The real
  supabase-js client and the real sync engine run in the page; only the network is replaced.
*/

export const ACCOUNT = { id: "22222222-2222-4222-8222-222222222222", email: "atleta@example.test", password: "correct horse battery" } as const;

const base64url = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

function session() {
  const expiresAt = Math.floor(nowMs() / 1000) + 3600;
  const token = `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({ sub: ACCOUNT.id, exp: expiresAt, role: "authenticated" })}.signature`;
  const user = { id: ACCOUNT.id, aud: "authenticated", role: "authenticated", email: ACCOUNT.email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: expiresAt, refresh_token: "refresh-placeholder", user };
}

export interface FakeSupabase {
  readonly cloud: FakeCloud;
  /** While true every request fails like a lost connection (a fulfilled route would otherwise answer even when the context is offline). */
  offline: boolean;
  /** Every request URL that was answered, so a test can prove nothing else left the browser. */
  readonly answered: string[];
  /** The objects of the private photo bucket, by name (`food-photos/<uid>/<path>`): what the app uploaded. */
  readonly objects: Map<string, StoredObject>;
  /** Object names a signed address was asked for, in order. */
  readonly signed: string[];
  /** The room of the account for photos: over it an upload is refused as the access rules of the real server do. */
  quotaBytes: number;
  /** The `recipe-import` Edge Function, invented: what it answers for an address. Without one it answers `unavailable`. */
  recipeImport: ((url: string) => { readonly status: number; readonly body: unknown }) | null;
  /** The calls the function got: the address asked and whether the request carried the signed-in account's token. */
  readonly recipeImportCalls: { readonly url: string; readonly bearer: boolean }[];
  /** The `delete-account` Edge Function, invented: `null` answers 200 after emptying the account's photo folder; `"photos-failed"` answers 502 and keeps everything. */
  deleteAccount: "photos-failed" | null;
  /** The calls it got: the confirmation word the body carried and whether the request carried a token. */
  readonly deleteAccountCalls: { readonly confirm: unknown; readonly bearer: boolean }[];
}

export interface StoredObject {
  readonly bytes: Buffer;
  readonly contentType: string;
}

/** The file inside a multipart upload (storage-js sends the blob as a form part). */
function filePart(body: Buffer, contentTypeHeader: string): StoredObject | null {
  const boundary = /boundary=(.+)$/.exec(contentTypeHeader)?.[1];
  if (boundary === undefined) return { bytes: body, contentType: contentTypeHeader };
  const text = body.toString("latin1");
  let from = 0;
  for (;;) {
    const open = text.indexOf(`--${boundary}`, from);
    if (open < 0) return null;
    const headEnd = text.indexOf("\r\n\r\n", open);
    const close = text.indexOf(`\r\n--${boundary}`, headEnd);
    if (headEnd < 0 || close < 0) return null;
    const head = text.slice(open, headEnd);
    const type = /content-type: ([^\r\n]+)/i.exec(head)?.[1];
    if (type !== undefined && /filename/i.test(head)) return { bytes: body.subarray(headEnd + 4, close), contentType: type.trim() };
    from = close + 2;
  }
}

/** Answer every Supabase request of this browser context from memory. A second device passes the `cloud` and the `objects` of the first. */
export async function installFakeSupabase(context: BrowserContext, cloud: FakeCloud = new FakeCloud(liveNowMs), objects: Map<string, StoredObject> = new Map()): Promise<FakeSupabase> {
  const answered: string[] = [];
  const fake: FakeSupabase = { cloud, offline: false, answered, objects, signed: [], quotaBytes: 500_000_000, recipeImport: null, recipeImportCalls: [], deleteAccount: null, deleteAccountCalls: [] };

  const usedBytes = (): number => [...fake.objects.values()].reduce((sum, object) => sum + object.bytes.length, 0);

  async function answer(route: Route): Promise<void> {
    const request = route.request();
    if (fake.offline) return route.abort("internetdisconnected");
    const url = new URL(request.url());
    answered.push(`${request.method()} ${url.pathname}`);
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-headers": request.headers()["access-control-request-headers"] ?? "authorization, apikey, content-type",
      "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
      "content-type": "application/json",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const storage = /^\/storage\/v1\/object(?:\/(sign))?\/(.+)$/.exec(url.pathname);
    if (storage !== null) {
      const mode = storage[1];
      const name = decodeURIComponent(storage[2] ?? "");
      if (request.method() === "POST" && mode === "sign") {
        fake.signed.push(name);
        if (!fake.objects.has(name)) return route.fulfill({ status: 404, headers, body: JSON.stringify({ statusCode: "404", error: "not_found", message: "Object not found" }) });
        return route.fulfill({ status: 200, headers, body: JSON.stringify({ signedURL: `/object/sign/${name}?token=fake-token` }) });
      }
      if (request.method() === "GET" && mode === "sign") {
        const object = fake.objects.get(name);
        return object === undefined ? route.fulfill({ status: 404, headers, body: "{}" }) : route.fulfill({ status: 200, headers: { ...headers, "content-type": object.contentType }, body: object.bytes });
      }
      if (request.method() === "DELETE") {
        const prefixes = (JSON.parse(request.postData() ?? "{}") as { prefixes?: string[] }).prefixes ?? [];
        for (const prefix of prefixes) fake.objects.delete(`${name}/${prefix}`);
        return route.fulfill({ status: 200, headers, body: "[]" });
      }
      if (request.method() === "POST" || request.method() === "PUT") {
        const object = filePart(request.postDataBuffer() ?? Buffer.alloc(0), request.headers()["content-type"] ?? "");
        if (object === null) return route.fulfill({ status: 400, headers, body: JSON.stringify({ message: "no file" }) });
        if (usedBytes() >= fake.quotaBytes) return route.fulfill({ status: 400, headers, body: JSON.stringify({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }) });
        fake.objects.set(name, object);
        return route.fulfill({ status: 200, headers, body: JSON.stringify({ Key: name, Id: "fake" }) });
      }
    }
    if (url.pathname === "/functions/v1/recipe-import" && request.method() === "POST") {
      const asked = (JSON.parse(request.postData() ?? "{}") as { url?: string }).url ?? "";
      fake.recipeImportCalls.push({ url: asked, bearer: /^Bearer \S+/.test(request.headers()["authorization"] ?? "") });
      const reply = fake.recipeImport?.(asked) ?? { status: 503, body: { error: "unavailable" } };
      return route.fulfill({ status: reply.status, headers, body: JSON.stringify(reply.body) });
    }
    if (url.pathname === "/functions/v1/delete-account" && request.method() === "POST") {
      const asked = JSON.parse(request.postData() ?? "{}") as { confirm?: unknown };
      fake.deleteAccountCalls.push({ confirm: asked.confirm, bearer: /^Bearer \S+/.test(request.headers()["authorization"] ?? "") });
      if (fake.deleteAccount === "photos-failed") return route.fulfill({ status: 502, headers, body: JSON.stringify({ error: "photos-failed" }) });
      const folder = `food-photos/${ACCOUNT.id}/`;
      const mine = [...fake.objects.keys()].filter((name) => name.startsWith(folder));
      for (const name of mine) fake.objects.delete(name);
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ deleted: true, photosRemoved: mine.length }) });
    }
    const body = request.postData() === null ? {} : (JSON.parse(request.postData() ?? "{}") as Record<string, unknown>);

    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      const right = body["email"] === ACCOUNT.email && body["password"] === ACCOUNT.password;
      return right
        ? route.fulfill({ status: 200, headers, body: JSON.stringify(session()) })
        : route.fulfill({ status: 400, headers, body: JSON.stringify({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }) });
    }
    if (url.pathname === "/auth/v1/token") return route.fulfill({ status: 200, headers, body: JSON.stringify(session()) });
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers, body: "" });
    if (url.pathname === "/auth/v1/user") return route.fulfill({ status: 200, headers, body: JSON.stringify(session().user) });
    if (url.pathname === "/rest/v1/rpc/photo_storage_status") {
      const folder = `food-photos/${ACCOUNT.id}/`;
      const paths = [...fake.objects.keys()].filter((name) => name.startsWith(folder)).map((name) => name.slice(folder.length));
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ usedBytes: usedBytes(), quotaBytes: fake.quotaBytes, projectFull: false, paths }) });
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const reply = cloud.call(url.pathname.slice("/rest/v1/rpc/".length), body);
      return route.fulfill({ status: reply.status, headers, body: JSON.stringify(reply.body) });
    }
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ message: "not faked" }) });
  }

  await context.route(/^https:\/\/[a-z0-9-]+\.supabase\.co\//, (route) => answer(route));
  return fake;
}

/** Signs in and links this device by merging, as a person does: from here on records and photos are synced. */
export async function signInAndLink(page: Page): Promise<void> {
  await page.goto("/account");
  await page.getByLabel("E-mail").fill(ACCOUNT.email);
  await page.getByLabel("Password").fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await page.getByRole("button", { name: "Controlla i dati" }).click();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page).toHaveURL("/account");
  await expect(page.getByRole("link", { name: /Dati al sicuro/ })).toBeVisible();
}
