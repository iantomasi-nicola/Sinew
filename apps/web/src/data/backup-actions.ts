import { exportBackup, exportFullBackup } from "@sinew/data";
import { download } from "../components/download";
import { createImageStore } from "../features/foods/photo/backup-port";
import { sharedPhotoLocal } from "../features/foods/photo/browser";
import { gzipText } from "../net/file-limits";
import { browserKeyValue } from "../sync/browser";
import { backupOptions } from "./assistant-backup";
import { recordBackup } from "./backup-state";
import type { AppRuntime } from "./types";

const stamp = (runtime: AppRuntime): string => new Date(runtime.data.ctx.now()).toISOString().slice(0, 10);

/** The data only (no photos): a file download. Counts as a backup once the file has been handed to the browser. */
export async function saveBackup(runtime: AppRuntime): Promise<void> {
  const text = await exportBackup(runtime.data.ctx, backupOptions());
  download(text, `sinew-backup-${stamp(runtime)}.json`);
  recordBackup(browserKeyValue(), runtime.data.ctx.now());
}

/** The data and the photo thumbnails held on this device, compressed (gzip): the pictures are base64 text and the file shrinks to about a third. Restore reads it as it reads the plain one. */
export async function saveFullBackup(runtime: AppRuntime): Promise<{ readonly images: number; readonly missing: number }> {
  const full = await exportFullBackup(runtime.data.ctx, createImageStore(sharedPhotoLocal(), null), backupOptions());
  download(await gzipText(full.text), `sinew-backup-completo-${stamp(runtime)}.json.gz`, "application/gzip");
  recordBackup(browserKeyValue(), runtime.data.ctx.now());
  return { images: full.images, missing: full.missing };
}
