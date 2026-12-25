import { RUN_TEST_KINDS, type IsoDate, type RunTest, type RunTestKind } from "@sinew/domain";
import { Button, Card, DayStrip, ErrorState, Field, PageHeader, SegmentedControl, Skeleton, Snackbar } from "@sinew/ui";
import { useState } from "react";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatShortDay, todayIso } from "../checkin/format";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { deleteRunTest, saveRunTest, useRunTests } from "./data";
import { formatTestTime, parseTestKm, parseTestTime } from "./model";
import styles from "./RunTests.module.css";
import { RUN_TESTS_MESSAGES } from "./messages";

/** `/progress/runtests` — log a running test (day, kind, and only the outcome that was measured) and read the history. */
export function RunTests() {
  return <WithRuntime>{(runtime) => <Data runtime={runtime} />}</WithRuntime>;
}

function Data({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(RUN_TESTS_MESSAGES);
  const state = useRunTests(runtime);
  if (state.status === "failed") return <ErrorState title={t("rt.failed")}>{t("rt.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  return <Screen runtime={runtime} tests={state.tests} unreadable={state.unreadable} />;
}

const NOMINAL_METERS: Readonly<Partial<Record<RunTestKind, number>>> = { "3k": 3000, "5k": 5000, "10k": 10_000 };

interface Notice {
  readonly text: string;
  readonly error?: boolean;
  /** What «Undo» puts back: the test just saved (to remove) or just deleted (to restore). */
  readonly undo?: { readonly saved: RunTest } | { readonly deleted: RunTest } | { readonly edited: RunTest };
}

function Screen({ runtime, tests, unreadable }: { readonly runtime: AppRuntime; readonly tests: readonly RunTest[]; readonly unreadable: number }) {
  const t = useCatalog(RUN_TESTS_MESSAGES);
  const { locale } = useLocale();
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const today = todayIso(runtime.data.ctx.now());
  const [day, setDay] = useState<IsoDate>(today);
  const [kind, setKind] = useState<RunTestKind>("5k");
  const [time, setTime] = useState("");
  const [distance, setDistance] = useState("");
  const [note, setNote] = useState("");
  const [bad, setBad] = useState<{ readonly time: boolean; readonly distance: boolean }>({ time: false, distance: false });
  const [notice, setNotice] = useState<Notice | null>(null);
  /** The test being edited: the form then writes over it (same id) instead of adding a new one. */
  const [editing, setEditing] = useState<RunTest | null>(null);

  const clearForm = (): void => {
    setEditing(null);
    setTime("");
    setDistance("");
    setNote("");
    setBad({ time: false, distance: false });
  };

  const edit = (test: RunTest): void => {
    setEditing(test);
    setDay(test.day);
    setKind(test.kind);
    setTime(test.durationSeconds === undefined ? "" : formatTestTime(test.durationSeconds));
    setDistance(test.distanceMeters === undefined ? "" : String(test.distanceMeters / 1000));
    setNote(test.note ?? "");
    setBad({ time: false, distance: false });
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const seconds = parseTestTime(time);
    const meters = parseTestKm(distance);
    const next = { time: seconds === null, distance: meters === null };
    setBad(next);
    if (next.time || next.distance) return;
    const done = await saveRunTest(runtime, {
      id: editing?.id ?? runtime.data.ctx.newId(),
      day,
      kind,
      ...(seconds === undefined || seconds === null ? {} : { durationSeconds: seconds }),
      ...(meters === undefined || meters === null ? {} : { distanceMeters: meters }),
      ...(note.trim() === "" ? {} : { note }),
    });
    if (!done.ok) return setNotice({ text: t("rt.writeFailed"), error: true });
    const previous = editing;
    clearForm();
    setNotice(previous === null ? { text: t("rt.saved"), undo: { saved: done.value } } : { text: t("rt.edited"), undo: { edited: previous } });
  };

  const remove = async (test: RunTest): Promise<void> => setNotice((await deleteRunTest(runtime, test.id)) ? { text: t("rt.deleted"), undo: { deleted: test } } : { text: t("rt.writeFailed"), error: true });

  const undo = async (): Promise<void> => {
    const target = notice?.undo;
    if (target === undefined) return;
    const ok = "saved" in target ? await deleteRunTest(runtime, target.saved.id) : (await saveRunTest(runtime, "deleted" in target ? target.deleted : target.edited)).ok;
    setNotice({ text: t(ok ? "rt.undone" : "rt.writeFailed"), ...(ok ? {} : { error: true }) });
  };

  /** The kind already says «5 km»: the distance is repeated only when the person typed another one. */
  const outcome = (test: RunTest): string => {
    const repeated = test.distanceMeters !== undefined && test.distanceMeters === NOMINAL_METERS[test.kind];
    const parts = [test.durationSeconds === undefined ? null : formatTestTime(test.durationSeconds), test.distanceMeters === undefined || repeated ? null : `${formatNumber(test.distanceMeters / 1000, locale, 3)} km`].filter((p) => p !== null);
    return parts.length === 0 ? t("rt.noOutcome") : parts.join(" · ");
  };

  return (
    <>
      <PageHeader back={<BackLink to="/progress">{t("rt.back")}</BackLink>} title={t("rt.title")} subtitle={t("rt.lead")} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          <DayStrip label={t("rt.day")} anchor={day} value={day} onChange={setDay} format={dayStrip} max={today} />
          <Card>
            <form className={styles["form"]} aria-label={editing === null ? t("rt.form") : t("rt.editing")} onSubmit={(e) => void submit(e)} noValidate>
              <SegmentedControl label={t("rt.kind")} options={RUN_TEST_KINDS.map((k) => ({ value: k, label: t(`rt.kind.${k}`) }))} value={kind} onChange={setKind} layout="row" />
              <div className={styles["fields"]}>
                <Field label={t("rt.time")} inputMode="numeric" autoComplete="off" value={time} onChange={(e) => setTime(e.target.value)} {...(bad.time ? { error: t("rt.timeInvalid") } : {})} />
                <Field label={t("rt.distance")} inputMode="decimal" autoComplete="off" value={distance} onChange={(e) => setDistance(e.target.value)} {...(bad.distance ? { error: t("rt.distanceInvalid") } : {})} />
              </div>
              <Field label={t("rt.note")} autoComplete="off" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
              <div className={styles["actions"]}>
                {editing !== null && (
                  <Button variant="text" onClick={clearForm}>
                    {t("rt.leaveEdit")}
                  </Button>
                )}
                <Button type="submit" variant="filled">
                  {editing === null ? t("rt.save") : t("rt.saveEdit")}
                </Button>
              </div>
            </form>
          </Card>
        </div>
        <div className={styles["column"]}>
          <Card>
            <div className={styles["form"]}>
              <p className={styles["heading"]}>{t("rt.history")}</p>
              {tests.length === 0 ? (
                <p className={styles["note"]}>{t("rt.empty")}</p>
              ) : (
                <ul className={styles["rows"]} aria-label={t("rt.history")}>
                  {tests.map((test) => (
                    <li key={test.id} className={styles["row"]}>
                      <span className={styles["what"]}>{t(`rt.kind.${test.kind}`)}</span>
                      <span className={styles["value"]}>{outcome(test)}</span>
                      <p className={styles["detail"]}>{test.note === undefined ? formatShortDay(test.day, locale) : `${formatShortDay(test.day, locale)} · ${test.note}`}</p>
                      <span className={styles["rowActions"]}>
                        <Button variant="text" onClick={() => edit(test)} aria-label={`${t("rt.edit")}: ${t(`rt.kind.${test.kind}`)} ${formatShortDay(test.day, locale)}`}>
                          {t("rt.edit")}
                        </Button>
                        <Button variant="text" onClick={() => void remove(test)} aria-label={`${t("rt.delete")}: ${t(`rt.kind.${test.kind}`)} ${formatShortDay(test.day, locale)}`}>
                          {t("rt.delete")}
                        </Button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
          {unreadable > 0 && <p className={styles["note"]}>{fill(t("rt.rejected"), { count: unreadable })}</p>}
        </div>
      </div>
      {notice !== null && (
        <Snackbar {...(notice.error === true ? { error: true } : {})} {...(notice.undo === undefined ? {} : { action: <Button variant="text" onClick={() => void undo()}>{t("rt.undo")}</Button> })}>
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
