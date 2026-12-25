import type { CollectionSchemas } from "./record";

/** Validation was asked for before the collection schemas were loaded: it would have judged every collection «free», so it stops instead. */
export class SchemasNotLoadedError extends Error {
  constructor(collection: string) {
    super(`the schema of "${collection}" is not loaded yet: await DataContext.loadSchemas() before validating`);
    this.name = "SchemasNotLoadedError";
  }
}

export interface LazySchemas {
  /** The map `validateRecord` reads. Until `load()` has finished, reading any collection from it throws `SchemasNotLoadedError`. */
  readonly schemas: CollectionSchemas;
  readonly loaded: boolean;
  /** Fetch the schemas once (concurrent callers share the same load; a failed load can be retried). */
  load(): Promise<void>;
}

/**
 * The record schemas are the biggest part of the code the first screen does not need (reading goes through the screens' own decoders).
 * They arrive on demand from `loader` (a dynamic import), and the data layer awaits `load()` before any write, pull, restore or import,
 * so every record that enters still passes its Zod schema: only the moment the schema is fetched changes.
 */
export function createLazySchemas(loader: () => Promise<CollectionSchemas>): LazySchemas {
  let ready: CollectionSchemas | null = null;
  let pending: Promise<void> | null = null;
  const schemas = new Proxy<CollectionSchemas>(
    {},
    {
      get: (_target, key) => {
        if (ready === null) throw new SchemasNotLoadedError(String(key));
        return ready[key as string];
      },
    },
  );
  return {
    schemas,
    get loaded() {
      return ready !== null;
    },
    load() {
      if (ready !== null) return Promise.resolve();
      pending ??= loader().then(
        (loaded) => {
          ready = loaded;
        },
        (error: unknown) => {
          pending = null;
          throw error;
        },
      );
      return pending;
    },
  };
}
