import { INTERVALS_NAMESPACE, nameUuid, putRecord, removeRecord, runTestFromData, runTestToData } from "@sinew/data";
import { createRunTest, err, ok, type IsoDate, type Result, type RunTest, type RunTestInput } from "@sinew/domain";
import { useMemo } from "react";
import { useCollection } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { readRows } from "../pantry/read";

export const RUN_TESTS = "run_tests";
export const RUN_TESTS_PATH = "/progress/runtests";

export type RunTestsData =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly tests: readonly RunTest[]; readonly unreadable: number };

/** The running tests, live, newest first. Rows the bridge refuses are counted, never hidden. */
export function useRunTests(runtime: AppRuntime): RunTestsData {
  const state = useCollection(runtime, RUN_TESTS);
  return useMemo<RunTestsData>(() => {
    if (state.status !== "ready") return { status: state.status };
    const rows = readRows(RUN_TESTS, state.records, runTestFromData);
    return { status: "ready", tests: [...rows.items].sort((a, b) => (a.day === b.day ? (a.id < b.id ? -1 : 1) : a.day < b.day ? 1 : -1)), unreadable: rows.unreadable.length };
  }, [state]);
}

/** The day of the latest test in a list, or `null`. */
export const latestTestDay = (tests: readonly RunTest[]): IsoDate | null => tests.reduce<IsoDate | null>((best, t) => (best === null || t.day > best ? t.day : best), null);

/** Create or replace a test. The error is a domain code, or `write` when the archive refused it. */
export async function saveRunTest(runtime: AppRuntime, input: RunTestInput): Promise<Result<RunTest, string>> {
  const made = createRunTest(input);
  if (!made.ok) return made;
  const written = await putRecord(runtime.data.ctx, { collection: RUN_TESTS, id: made.value.id }, runTestToData(made.value));
  return written.ok ? ok(made.value) : err("write");
}

export async function deleteRunTest(runtime: AppRuntime, id: string): Promise<boolean> {
  return (await removeRecord(runtime.data.ctx, { collection: RUN_TESTS, id })).ok;
}

/** The id of the test a device made out of the old «test done on day D» setting: the same on every device, so two of them never write two. */
export const legacyTestId = (day: IsoDate): string => nameUuid(INTERVALS_NAMESPACE, `run-test-legacy:${day}`);
