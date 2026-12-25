import { createClient } from "@supabase/supabase-js";
import { createHandler } from "./handler.ts";

/*
  Supabase Edge Function entry (Deno): the only file that touches Deno or the Supabase client. The service role key is
  provided by the platform to the function (SUPABASE_SERVICE_ROLE_KEY): it is never in the repository. The logic is in
  handler.ts, tested in Node with fakes. Not provable without a real Supabase project: docs/PRODUCTION.md.
*/

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response> | Response): unknown;
};

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BUCKET = "food-photos";

const options = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const asCaller = (token: string) => createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, ...options });
const admin = () => createClient(url, serviceKey, options);

Deno.serve(
  createHandler({
    async authenticate(token) {
      const { data, error } = await asCaller(token).auth.getUser(token);
      return error === null && data.user !== null ? data.user.id : null;
    },
    async listPhotos(userId, limit) {
      const { data, error } = await admin().storage.from(BUCKET).list(userId, { limit });
      if (error !== null) throw error;
      // Entries without an id are sub-folders; the app writes none, and the guard trigger would refuse the account anyway.
      return (data ?? []).filter((entry) => entry.id !== null).map((entry) => `${userId}/${entry.name}`);
    },
    async removePhotos(paths) {
      const { data, error } = await admin().storage.from(BUCKET).remove([...paths]);
      if (error !== null) throw error;
      return data.length;
    },
    async deleteUser(userId) {
      const { error } = await admin().auth.admin.deleteUser(userId);
      if (error !== null) throw error;
    },
  }),
);
