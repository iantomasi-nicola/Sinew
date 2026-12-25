import { createHash } from "node:crypto";
import { nowMs } from "./clock";
import { BACKUP_FORMAT, BACKUP_VERSION, canonicalJson, type Json } from "@sinew/data";

export interface NoteRecord {
  readonly id: string;
  readonly text: string;
}

/** A synthetic note, valid for the data layer: no schema applies to the `sandbox` collection. */
export function note(n: number, text: string): NoteRecord {
  return { id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, text };
}

/** A Sinew backup file (format version 1) holding synthetic notes; the checksum is the one the data layer verifies. */
export function backupWith(notes: readonly NoteRecord[], extra: readonly Json[] = [], newerByMs = 0): Buffer {
  const wall = nowMs() - 60_000 + newerByMs;
  const records: Json[] = notes.map((n, i) => ({
    collection: "sandbox",
    id: n.id,
    data: { text: n.text },
    hlc: `${String(wall + i).padStart(15, "0")}:000000:e2e`,
    deleted: false,
  }));
  records.push(...extra);
  const checksum = `sha256:${createHash("sha256").update(canonicalJson(records)).digest("hex")}`;
  return Buffer.from(JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: nowMs(), checksum, records }));
}
