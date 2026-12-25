import { CADENCE_CHOICES, CADENCE_KINDS, DEFAULT_MEAL_TIMES, PRE_WORKOUT_LEADS, repeatingReminders, type CadenceKind, type ReminderSettings, type RepeatingReminder } from "@sinew/domain";
import { Button, buttonClassName, Callout, Card, ErrorState, PageHeader, Section, SegmentedControl, Skeleton, Switch, TimeField } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { fill, useFormat } from "../../pantry/format";
import { latestTestDay, RUN_TESTS_PATH, saveRunTest, useRunTests } from "../../runtests/data";
import { useMoment, useSupplements } from "../../supplements/useSupplements";
import { NoticeBar, useNotice } from "../Notice";
import styles from "../Nutrition.module.css";
import { reminderIcs } from "./ics";
import { REMINDER_MESSAGES } from "./messages";
import { useNotifier } from "./NotifierContext";
import { useReminderSettings, writeLast, writeSettings } from "./settings";

const DEFAULT_CHECKIN = "08:00";
const DEFAULT_CADENCE_TIME = "09:00";
/** The interval the screen starts with: the middle choice. */
const DEFAULT_EVERY: Readonly<Record<CadenceKind, number>> = { measures: 14, health: 30, photos: 30, runTest: 56 };
const DEFAULT_JOURNAL = "21:00";
const DEFAULT_SORENESS = "08:30";

/** `/meals/reminders`: the reminders of this device, all off by default. */
export function Reminders() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

function save(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "sinew-promemoria.ics";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(REMINDER_MESSAGES);
  const format = useFormat();
  const notifier = useNotifier();
  const settings = useReminderSettings();
  const now = useMoment(runtime);
  const state = useSupplements(runtime);
  const tests = useRunTests(runtime);
  const lastTest = tests.status === "ready" ? latestTestDay(tests.tests) : null;
  const [permission, setPermission] = useState(() => notifier.permission());
  const [names, setNames] = useState(true);
  const [notice, setNotice] = useNotice();

  if (state.status === "failed") return <ErrorState title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  const active = state.supplements.filter((s) => s.active);

  /** Turning one on asks the browser first (only a tap may ask); the choice is kept even when it says no, for the calendar file. */
  const change = async (next: ReminderSettings, on: boolean): Promise<void> => {
    if (on) {
      // From now on: turning it on in the evening does not ring what was due in the morning.
      writeLast(now);
      if (permission === "default") setPermission(await notifier.ask());
    }
    if (!writeSettings(next)) setNotice({ text: t("rem.notKept"), error: true });
  };

  const tryOne = async (): Promise<void> => {
    const shown = await notifier.show({ title: "Sinew", body: t("rem.testBody"), tag: "test", path: "/meals/reminders" }).catch(() => false);
    setNotice(shown ? { text: t("rem.testSent") } : { text: t("rem.testFailed"), error: true });
  };

  const download = (): void => {
    const list = repeatingReminders(settings, state.supplements, DEFAULT_MEAL_TIMES, now.day, { measures: null, health: null, photos: null, runTest: lastTest });
    if (list.length === 0) return setNotice({ text: t("rem.calendarNone") });
    const title = (r: RepeatingReminder): string => (r.kind === "supplements" ? (names ? r.names.join(", ") : fill(t("rem.note.supplements"), { clock: r.clock })) : t(`rem.note.${r.kind}`));
    save(reminderIcs(list, { stamp: new Date(runtime.data.ctx.now()).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""), title }));
    setNotice({ text: fill(t("rem.calendarDone"), { count: String(list.length) }) });
  };

  return (
    <>
      <PageHeader back={<BackLink to="/more">{t("rem.back")}</BackLink>} title={t("rem.title")} subtitle={t("rem.lead")} />
      <Section title={t("rem.app")} description={t("rem.appNote")}>
        <Card>
          <div className={styles["stack"]}>
            <div>
              <Switch checked={settings.supplements} onChange={(on) => void change({ ...settings, supplements: on }, on)}>
                {t("rem.supplements")}
              </Switch>
              <p className={styles["note"]}>
                {active.length > 0 ? (
                  t("rem.supplementsNote")
                ) : (
                  t("rem.noSupplements")
                )}
              </p>
              {active.length === 0 && (
                <Link to="/checkin/supplements" className={`${buttonClassName("text")} ${styles["flushAction"] ?? ""}`}>
                  {t("rem.addSupplements")}
                </Link>
              )}
            </div>
            <div>
              <Switch checked={settings.checkin !== null} onChange={(on) => void change({ ...settings, checkin: on ? DEFAULT_CHECKIN : null }, on)}>
                {t("rem.checkin")}
              </Switch>
              <p className={styles["note"]}>{t("rem.checkinNote")}</p>
            </div>
            {settings.checkin !== null && <TimeField label={t("rem.checkinTime")} invalid={t("rem.timeInvalid")} value={settings.checkin} onChange={(clock) => clock !== "" && void change({ ...settings, checkin: clock }, false)} />}
            <div>
              <Switch checked={settings.journal !== null} onChange={(on) => void change({ ...settings, journal: on ? DEFAULT_JOURNAL : null }, on)}>
                {t("rem.journal")}
              </Switch>
              <p className={styles["note"]}>{t("rem.journalNote")}</p>
            </div>
            {settings.journal !== null && <TimeField label={t("rem.journalTime")} invalid={t("rem.timeInvalid")} value={settings.journal} onChange={(clock) => clock !== "" && void change({ ...settings, journal: clock }, false)} />}
            <div>
              <Switch checked={settings.soreness !== null} onChange={(on) => void change({ ...settings, soreness: on ? DEFAULT_SORENESS : null }, on)}>
                {t("rem.soreness")}
              </Switch>
              <p className={styles["note"]}>{t("rem.sorenessNote")}</p>
            </div>
            {settings.soreness !== null && <TimeField label={t("rem.sorenessTime")} invalid={t("rem.timeInvalid")} value={settings.soreness} onChange={(clock) => clock !== "" && void change({ ...settings, soreness: clock }, false)} />}
            {permission === "default" && <p className={styles["note"]}>{t("rem.permission")}</p>}
            {permission === "denied" && <Callout flat>{t("rem.denied")}</Callout>}
            {permission === "unsupported" && <Callout flat>{t("rem.unsupported")}</Callout>}
            {permission === "granted" && (
              <Button variant="tonal" onClick={() => void tryOne()}>
                {t("rem.test")}
              </Button>
            )}
          </div>
        </Card>
      </Section>
      <Section title={t("rem.periodic")} description={t("rem.periodicNote")}>
        <Card>
          <div className={styles["stack"]}>
            {CADENCE_KINDS.map((kind) => {
              const cadence = settings[kind];
              return (
                <div key={kind} className={styles["stack"]}>
                  <div>
                    <Switch checked={cadence !== null} onChange={(on) => void change({ ...settings, [kind]: on ? { everyDays: DEFAULT_EVERY[kind], clock: DEFAULT_CADENCE_TIME, since: now.day } : null }, on)}>
                      {t(`rem.${kind}`)}
                    </Switch>
                    <p className={styles["note"]}>{t(`rem.${kind}Note`)}</p>
                  </div>
                  {cadence !== null && (
                    <>
                      <SegmentedControl
                        label={`${t(`rem.${kind}`)}: ${t("rem.every")}`}
                        options={CADENCE_CHOICES[kind].map((n) => ({ value: String(n), label: fill(t("rem.everyDays"), { n: String(n) }) }))}
                        value={String(cadence.everyDays)}
                        onChange={(value) => void change({ ...settings, [kind]: { ...cadence, everyDays: Number(value) } }, false)}
                      />
                      <TimeField label={`${t(`rem.${kind}`)}: ${t("rem.at")}`} invalid={t("rem.timeInvalid")} value={cadence.clock} onChange={(clock) => clock !== "" && void change({ ...settings, [kind]: { ...cadence, clock } }, false)} />
                    </>
                  )}
                  {kind === "runTest" && cadence !== null && (
                    <div className={styles["stack"]}>
                      <p className={styles["note"]}>{lastTest === null ? t("rem.testNever") : fill(t("rem.testLast"), { day: format.day(lastTest) })}</p>
                      <Button
                        variant="tonal"
                        onClick={() => void saveRunTest(runtime, { id: runtime.data.ctx.newId(), day: now.day, kind: "other" }).then((saved) => setNotice(saved.ok ? { text: t("rem.testMarked") } : { text: t("rem.notKept"), error: true }))}
                      >
                        {t("rem.testDone")}
                      </Button>
                      <Link className={`${buttonClassName("text")} ${styles["flushAction"] ?? ""}`} to={RUN_TESTS_PATH}>{t("rem.testLog")}</Link>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </Section>
      <Section title={t("rem.pre")} description={t("rem.preNote")}>
        <Card>
          <div className={styles["stack"]}>
            <Switch checked={settings.preWorkout !== null} onChange={(on) => void change({ ...settings, preWorkout: on ? { leadMinutes: 120, which: "hard-or-long" } : null }, on)}>
              {t("rem.pre")}
            </Switch>
            {settings.preWorkout !== null && (
              <>
                <SegmentedControl
                  label={t("rem.preLead")}
                  options={PRE_WORKOUT_LEADS.map((m) => ({ value: String(m), label: fill(t("rem.preLeadOption"), { h: format.number(m / 60) }) }))}
                  value={String(settings.preWorkout.leadMinutes)}
                  onChange={(value) => void change({ ...settings, preWorkout: { ...settings.preWorkout, leadMinutes: PRE_WORKOUT_LEADS.find((m) => String(m) === value) ?? 120, which: settings.preWorkout?.which ?? "all" } }, false)}
                />
                <SegmentedControl
                  label={t("rem.preWhich")}
                  options={[
                    { value: "hard-or-long", label: t("rem.preHard") },
                    { value: "all", label: t("rem.preAll") },
                  ]}
                  value={settings.preWorkout.which}
                  onChange={(value) => void change({ ...settings, preWorkout: { leadMinutes: settings.preWorkout?.leadMinutes ?? 120, which: value } }, false)}
                />
                <p className={styles["note"]}>{t("rem.preWhichNote")}</p>
              </>
            )}
          </div>
        </Card>
      </Section>
      <Section title={t("rem.calendar")} description={t("rem.calendarNote")}>
        <Card>
          <div className={styles["stack"]}>
            <Switch checked={names} onChange={setNames}>
              {t("rem.calendarNames")}
            </Switch>
            <Button variant="tonal" onClick={download}>
              {t("rem.calendarGet")}
            </Button>
          </div>
        </Card>
      </Section>
      <NoticeBar notice={notice} undoLabel="" />
    </>
  );
}
