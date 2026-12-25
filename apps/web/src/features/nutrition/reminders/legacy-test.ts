import type { IsoDate } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import { legacyTestId, RUN_TESTS, saveRunTest } from "../../runtests/data";
import { clearLegacyLastTest, readLegacyLastTest } from "./settings";

/**
 * Before the register of running tests, «test done on day D» was one setting of this device (`lastTest`). It moves into the register as ONE test of
 * kind «other» on that day, with no outcome (none was ever typed), under an id that depends only on the day: two devices that both migrate write the
 * same record. The old key is dropped only after the record is safely in the archive, so a failed write loses nothing.
 * Returns `true` when something was moved.
 */
export async function migrateLastTest(runtime: AppRuntime): Promise<boolean> {
  const day: IsoDate | null = readLegacyLastTest();
  if (day === null) return false;
  const id = legacyTestId(day);
  const there = await runtime.data.store.get({ collection: RUN_TESTS, id });
  if (there === undefined || there.deleted) {
    const saved = await saveRunTest(runtime, { id, day, kind: "other" });
    if (!saved.ok) return false;
  }
  return clearLegacyLastTest();
}
