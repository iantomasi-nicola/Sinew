/*
  The part of Supabase Edge Functions the app uses, described by what it does so that no screen imports supabase-js and tests
  hand in a fake. `SupabaseClient["functions"]` satisfies it as it is. The function runs as the signed-in account: the client
  sends that account's token.
*/

export interface FunctionsFailure {
  readonly name?: string | undefined;
  readonly message: string;
  /** For an error answer of the function (`FunctionsHttpError`) the `Response`; absent when the request got no answer. */
  readonly context?: unknown;
}

export interface FunctionsClient {
  invoke(name: string, options: { readonly body: Record<string, unknown>; readonly signal?: AbortSignal }): PromiseLike<{ readonly data: unknown; readonly error: FunctionsFailure | null }>;
}
