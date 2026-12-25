import { DEFAULT_MEAL_TIMES, repeatingReminders, type ReminderSettings, type RepeatingReminder } from "@sinew/domain";
import { Button, buttonClassName, Callout, Card, ErrorState, PageHeader, Section, Skeleton, Switch, TimeField } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { fill, useFormat } from "../../pantry/format";
import { useMoment, useSupplements } from "../../supplements/useSupplements";
import { NoticeBar, useNotice } from "../Notice";
import styles from "../Nutrition.module.css";
import { reminderIcs } from "./ics";
import { REMINDER_MESSAGES } from "./messages";
import { useNotifier } from "./NotifierContext";
import { useReminderSettings, writeLast, writeSettings } from "./settings";

const DEFAULT_CHECKIN = "08:00";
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
    const list = repeatingReminders(settings, state.supplements, DEFAULT_MEAL_TIMES, now.day);
    if (list.length === 0) return setNotice({ text: t("rem.calendarNone") });
    const title = (r: RepeatingReminder): string => (r.kind === "checkin" ? t("rem.note.checkin") : r.kind === "journal" ? t("rem.note.journal") : r.kind === "soreness" ? t("rem.note.soreness") : names ? r.names.join(", ") : fill(t("rem.note.supplements"), { clock: r.clock }));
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
