/*
  The part of Supabase Storage the app uses (ADR 0009), described by what it does so that supabase-js is never imported
  by a screen and tests hand in a fake. `SupabaseClient["storage"]` satisfies it as it is.
*/

export interface StorageFailure {
  readonly message: string;
  /** HTTP status when the service answered; absent when the request never got an answer (offline, timeout). */
  readonly status?: number | undefined;
  readonly statusCode?: string | number | undefined;
}

export interface StorageBucket {
  upload(path: string, body: Blob, options: { readonly contentType: string; readonly upsert: boolean }): PromiseLike<{ readonly error: StorageFailure | null }>;
  remove(paths: string[]): PromiseLike<{ readonly error: StorageFailure | null }>;
  createSignedUrl(path: string, expiresInSeconds: number): PromiseLike<{ readonly data: { readonly signedUrl: string } | null; readonly error: StorageFailure | null }>;
}

export interface StorageClient {
  from(bucket: string): StorageBucket;
}

/** The signed-in account's storage: `userId` is the first folder of every object (RLS lets a person into their own folder only). */
export interface StorageSession {
  readonly userId: string;
  readonly storage: StorageClient;
  /** What the account has stored and how much room is left: the answer of `photo_storage_status()`, to be validated by the caller. */
  photoStatus(): PromiseLike<{ readonly data: unknown; readonly error: { readonly message: string } | null }>;
}
