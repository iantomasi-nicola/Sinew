import { createClient } from "@supabase/supabase-js";
import { createHandler } from "./handler.ts";

/*
  Supabase Edge Function entry (Deno). This is the only file of the function that touches Deno or the Supabase client;
  the logic is in handler.ts and ../_shared, tested in Node with fakes. Not provable without a real Supabase project:
  see docs/SECURITY.md.
*/

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response> | Response): unknown;
  resolveDns(host: string, type: "A" | "AAAA"): Promise<string[]>;
};

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

/** A client that acts as the caller (their own token): the quota function reads `auth.uid()` from it. */
const asCaller = (token: string) => createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });

async function resolveBoth(host: string): Promise<string[]> {
  const [a, aaaa] = await Promise.allSettled([Deno.resolveDns(host, "A"), Deno.resolveDns(host, "AAAA")]);
  return [...(a.status === "fulfilled" ? a.value : []), ...(aaaa.status === "fulfilled" ? aaaa.value : [])];
}

Deno.serve(
  createHandler({
    fetch: (target, init) => fetch(target, init),
    resolve: resolveBoth,
    async authenticate(token) {
      const { data, error } = await asCaller(token).auth.getUser(token);
      return error === null && data.user !== null ? data.user.id : null;
    },
    async consumeQuota(token) {
      const { data, error } = await asCaller(token).rpc("consume_recipe_import_quota");
      return error === null && typeof data === "boolean" ? data : "error";
    },
  }),
);
