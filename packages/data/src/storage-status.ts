/**
 * Persistent storage and quota, behind a port so the logic is testable and the
 * browser object is passed in rather than read from a global. Safari clears the
 * data of an uninstalled site after about 7 days without use unless storage is
 * persistent, so the "data is safe" indicator needs both answers.
 */
export interface StoragePort {
  persisted(): Promise<boolean>;
  persist(): Promise<boolean>;
  estimate(): Promise<{ readonly usage?: number; readonly quota?: number }>;
}

/** `null` means the browser did not say, which is not the same as "no" or zero. */
export interface StorageStatus {
  readonly persistent: boolean | null;
  readonly usageBytes: number | null;
  readonly quotaBytes: number | null;
}

/** Adapt `navigator.storage`; a method the browser lacks fails, and the readers below turn that into `null`. */
export function storageManagerPort(manager: StorageManager | undefined): StoragePort {
  const missing = (): never => {
    throw new Error("Storage API not available");
  };
  return {
    persisted: () => (manager?.persisted ? manager.persisted() : missing()),
    persist: () => (manager?.persist ? manager.persist() : missing()),
    estimate: () => (manager?.estimate ? manager.estimate() : missing()),
  };
}

async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

const finite = (value: number | undefined): number | null => (value !== undefined && Number.isFinite(value) && value >= 0 ? value : null);

/** Current state; never throws, never asks the user anything. */
export async function readStorageStatus(port: StoragePort): Promise<StorageStatus> {
  const [persistent, estimate] = await Promise.all([attempt(() => port.persisted()), attempt(() => port.estimate())]);
  return { persistent, usageBytes: finite(estimate?.usage), quotaBytes: finite(estimate?.quota) };
}

/**
 * Ask the browser to keep the data (some browsers show a prompt, so call it
 * after a user action, not at startup). Does nothing if already persistent.
 * Returns the status after the request.
 */
export async function requestPersistentStorage(port: StoragePort): Promise<StorageStatus> {
  const before = await readStorageStatus(port);
  if (before.persistent !== true) await attempt(() => port.persist());
  return readStorageStatus(port);
}
