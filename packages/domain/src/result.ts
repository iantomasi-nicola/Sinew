/** Expected domain failures are values; callers must handle both branches. */
export type Result<T, E extends string> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: E }>;
