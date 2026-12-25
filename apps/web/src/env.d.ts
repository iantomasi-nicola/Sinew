/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Public Supabase project URL; empty or missing means the app runs local-only. */
  readonly VITE_SUPABASE_URL?: string;
  /** Public publishable key of that project (never a service_role key). */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

/** The hosts of the security header's `connect-src` (see build/headers.ts); only the bundler writes it in, so tests do not have it. */
declare const __SINEW_CONNECT__: readonly string[];

/** Version, commit and date of this build, written in by the bundler (see vite.config.ts). */
declare const __SINEW_BUILD__: { readonly version: string; readonly commit: string; readonly builtAt: string };
