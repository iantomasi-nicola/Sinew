import { goalToData, putRecord, removeRecord } from "@sinew/data";
import { addDays, goalProgress, isIsoDate, type Goal, type GoalProgress, type IsoDate } from "@sinew/domain";
import { Button, Callout, Card, Chip, DayStrip, Disclosure, Facts, Field, Ring, SegmentedControl, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import type { WeighInRow } from "../checkin/records";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { fill, formatNumber, formatShortDay, parseDecimal } from "../checkin/format";
import { BODY_GOAL_KINDS, goalValues, isBodyGoal, newGoal, type BodyGoalKind, type NewGoalError } from "./indicators";
import { PROGRESS_MESSAGES } from "./messages";
import styles from "./Progress.module.css";

const GOALS = "goals";

/** Round deadlines offered first (weeks from today). */
const DEADLINE_WEEKS = [4, 8, 12] as const;

type Notice = { readonly text: "saved" | "deleted" | "failed"; readonly undo?: Goal };

/** Goals of the body (weight, body fat): where the person started, where they are, where they want to be. */
export function GoalsCard({
  runtime,
  goals,
  rows,
  today,
  locale,
}: {
  readonly runtime: AppRuntime;
  readonly goals: readonly Goal[];
  readonly rows: readonly WeighInRow[];
  readonly today: IsoDate;
  readonly locale: string;
}) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const [kind, setKind] = useState<BodyGoalKind>("weight");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState<IsoDate | null>(null);
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const [error, setError] = useState<NewGoalError | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const own = useMemo(() => goals.filter(isBodyGoal).sort((a, b) => (a.startDay < b.startDay ? 1 : a.startDay > b.startDay ? -1 : a.id < b.id ? -1 : 1)), [goals]);

  async function save(): Promise<void> {
    const made = newGoal({
      id: runtime.data.ctx.newId(),
      kind,
      target: parseDecimal(target),
      deadline: deadline !== null && isIsoDate(deadline) ? deadline : null,
      rows,
      today,
    });
    if (!made.ok) {
      setError(made.error);
      return;
    }
    setBusy(true);
    const done = await putRecord(runtime.data.ctx, { collection: GOALS, id: made.value.id }, goalToData(made.value));
    setBusy(false);
    if (!done.ok) {
      setNotice({ text: "failed" });
      return;
    }
    setError(null);
    setTarget("");
    setDeadline(null);
    setNotice({ text: "saved" });
  }

  async function remove(goal: Goal): Promise<void> {
    setBusy(true);
    const done = await removeRecord(runtime.data.ctx, { collection: GOALS, id: goal.id });
    setBusy(false);
    setNotice(done.ok ? { text: "deleted", undo: goal } : { text: "failed" });
  }

  async function undo(goal: Goal): Promise<void> {
    setBusy(true);
    const done = await putRecord(runtime.data.ctx, { collection: GOALS, id: goal.id }, goalToData(goal));
    setBusy(false);
    setNotice(done.ok ? null : { text: "failed" });
  }

  return (
    <Card>
      <h2 className={styles["heading"]}>{t("progress.goals")}</h2>
      {own.length === 0 && <Callout flat>{t("progress.goalsEmpty")}</Callout>}
      {own.map((goal) => (
        <GoalRow key={goal.id} goal={goal} rows={rows} today={today} locale={locale} busy={busy} onDelete={() => void remove(goal)} />
      ))}
      <Disclosure flush title={t("progress.goalNew")}>
        <form
          className={styles["form"]}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <SegmentedControl
            label={t("progress.goalKind")}
            value={kind}
            options={BODY_GOAL_KINDS.map((k) => ({ value: k, label: t(`progress.goalKind.${k}`) }))}
            onChange={(value) => {
              setKind(value);
              setError(null);
            }}
          />
          <Field
            label={t(`progress.goalTarget.${kind}`)}
            name="goalTarget"
            inputMode="decimal"
            autoComplete="off"
            value={target}
            onChange={(event) => {
              setTarget(event.target.value);
              setError(null);
            }}
            {...(error !== null && error !== "bad-deadline" ? { error: t(`progress.goalErr.${error}`) } : {})}
          />
          {/* The deadline is optional and often weeks away: a few round choices first, the strip to fine-tune the day (no native date field). */}
          <div className={styles["group"]}>
            <div className={styles["chips"]} role="group" aria-label={t("progress.goalDeadline")}>
              <Chip selected={deadline === null} onToggle={() => setDeadline(null)}>
                {t("progress.goalNoDeadline")}
              </Chip>
              {DEADLINE_WEEKS.map((weeks) => (
                <Chip key={weeks} selected={deadline === addDays(today, weeks * 7)} onToggle={() => setDeadline(addDays(today, weeks * 7))}>
                  {fill(t("progress.goalInWeeks"), { weeks })}
                </Chip>
              ))}
            </div>
            <DayStrip
              format={dayStrip}
              label={t("progress.goalDeadlineDay")}
              anchor={deadline ?? today}
              value={deadline}
              min={today}
              onChange={(day) => {
                setDeadline(day);
                setError(null);
              }}
            />
            {error === "bad-deadline" && (
              <p className={styles["small"]} role="alert">
                {t("progress.goalErr.bad-deadline")}
              </p>
            )}
          </div>
          <div>
            <Button busy={busy} onClick={() => void save()}>
              {t("progress.goalSave")}
            </Button>
          </div>
        </form>
      </Disclosure>
      {notice !== null && (
        <Snackbar
          error={notice.text === "failed"}
          {...(notice.undo !== undefined
            ? {
                action: (
                  <Button variant="text" busy={busy} onClick={() => void undo(notice.undo as Goal)}>
                    {t("progress.goalUndo")}
                  </Button>
                ),
              }
            : {})}
        >
          {notice.text === "failed" ? t("progress.goalFailed") : notice.text === "saved" ? t("progress.goalSaved") : t("progress.goalDeleted")}
        </Snackbar>
      )}
    </Card>
  );
}

/** The state of a goal in words: reached on a day, expired with what is missing, or what is missing; `null` with nothing to say yet. */
function goalStatus(kind: BodyGoalKind, progress: GoalProgress, deadline: IsoDate | undefined, locale: string, t: (key: keyof (typeof PROGRESS_MESSAGES)["it"]) => string): string | null {
  if (progress.achievedOn !== null) return fill(t("progress.goalAchieved"), { day: formatShortDay(progress.achievedOn, locale) });
  const parts: string[] = [];
  if (progress.expired && deadline !== undefined) parts.push(fill(t("progress.goalExpired"), { day: formatShortDay(deadline, locale) }));
  if (progress.remaining !== null) {
    // One decimal like the values beside it, never «0» while something is missing.
    const left = Math.max(0.1, Math.round(progress.remaining * 10) / 10);
    const gap = left === 1 ? t(`progress.goalGapOneValue.${kind}`) : fill(t(`progress.goalGapValue.${kind}`), { value: formatNumber(left, locale, 1) });
    const text = fill(t(left === 1 ? "progress.goalGapOne" : "progress.goalGap"), { gap });
    parts.push(parts.length === 0 ? text.charAt(0).toLocaleUpperCase(locale) + text.slice(1) : text);
  }
  return parts.length === 0 ? null : parts.join(" · ");
}

function GoalRow({
  goal,
  rows,
  today,
  locale,
  busy,
  onDelete,
}: {
  readonly goal: Goal & { readonly kind: BodyGoalKind };
  readonly rows: readonly WeighInRow[];
  readonly today: IsoDate;
  readonly locale: string;
  readonly busy: boolean;
  readonly onDelete: () => void;
}) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const progress = useMemo(() => goalProgress(goal, goalValues(goal.kind, rows, goal.startDay, today), today), [goal, rows, today]);
  const value = (v: number): string => fill(t(`progress.goalValue.${goal.kind}`), { value: formatNumber(v, locale, 1) });
  // Rounded down: «100 %» is written only when the goal is reached.
  const percent = formatNumber(Math.floor(progress.fraction * 100 + 1e-9), locale, 0);
  const status = goalStatus(goal.kind, progress, goal.deadline, locale, t);
  return (
    <div className={styles["goal"]}>
      <div className={styles["goalHead"]}>
        <Ring
          value={progress.fraction * 100}
          goal={100}
          size="5.5rem"
          label={fill(t("progress.goalRing"), { kind: t(`progress.goalKind.${goal.kind}`), percent, target: value(goal.target) })}
          valueText={`${percent} %`}
          loadingLabel={t("progress.chart.loading")}
          headers={{ metric: t("progress.goalHeader.metric"), value: t("progress.goalHeader.value") }}
          rows={[
            { label: t("progress.goalTargetFact"), value: value(goal.target) },
            { label: t("progress.goalNow"), value: progress.current === null ? t("progress.goalNoCurrent") : value(progress.current) },
          ]}
        />
        <div className={styles["goalTitle"]}>
          <h3 className={styles["goalName"]}>{t(`progress.goalKind.${goal.kind}`)}</h3>
          {status !== null && <p className={styles["small"]}>{status}</p>}
          {!progress.achieved && progress.touchedOn !== null && <p className={styles["small"]}>{fill(t("progress.goalTouched"), { day: formatShortDay(progress.touchedOn, locale) })}</p>}
        </div>
      </div>
      <Facts
        layout="grid"
        items={[
          { label: t("progress.goalFrom"), value: `${value(goal.startValue)} · ${formatShortDay(goal.startDay, locale)}` },
          { label: t("progress.goalNow"), value: progress.current === null ? t("progress.goalNoCurrent") : value(progress.current) },
          { label: t("progress.goalTargetFact"), value: value(goal.target) },
          // Once expired the status line under the name says the day: it is not written twice.
          ...(goal.deadline === undefined || (progress.expired && !progress.achieved)
            ? []
            : [
                {
                  label: t("progress.goalDeadlineFact"),
                  value: progress.expired
                    ? formatShortDay(goal.deadline, locale)
                    : fill(t(progress.daysLeft === 0 ? "progress.goalToday" : progress.daysLeft === 1 ? "progress.goalDayLeft" : "progress.goalDaysLeft"), { day: formatShortDay(goal.deadline, locale), days: progress.daysLeft ?? 0 }),
                },
              ]),
        ]}
      />
      <div className={styles["goalActions"]}>
        <Button variant="text" busy={busy} aria-label={fill(t("progress.goalDeleteLabel"), { kind: t(`progress.goalKind.${goal.kind}`) })} onClick={onDelete}>
          {t("progress.goalDelete")}
        </Button>
      </div>
    </div>
  );
}
