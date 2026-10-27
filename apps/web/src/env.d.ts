/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public Supabase project URL; empty or missing means the app runs local-only. */
  readonly VITE_SUPABASE_URL?: string;
  /** Public publishable key of that project (never a service_role key). */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
