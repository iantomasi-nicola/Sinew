import { createGoal, goalMeasure, goalProgress, goalValuesFromRecords, isIsoDate, type Goal, type GoalKind, type IsoDate, type PersonalRecord } from "@sinew/domain";
import { ActionBar, DateField, Button, buttonClassName, EmptyState, Field, List, ListItem, Section, Select, Sheet } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import type { AppRuntime } from "../../data/types";
import { fill } from "../pantry/format";
import { removeFrom, saveGoal } from "./actions";
import { parseNumber } from "./editor";
import type { TrainingFormat } from "./format";
import type { Notice } from "./Records";
import { trainingGoals } from "./records";
import shared from "./Training.module.css";

const KINDS: readonly GoalKind[] = ["distance", "time", "load", "reps", "custom"];

/**
 * The training goals: what the person wants to reach and by when. A goal that names an exercise or a distance is measured on the person's own
 * records (their best result so far, in the goal's unit); one without a subject cannot be, and says so instead of showing a made-up progress.
 */
export function GoalsTab({ runtime, goals, records, today, format, params, say }: { readonly runtime: AppRuntime; readonly goals: readonly Goal[]; readonly records: readonly PersonalRecord[]; readonly today: IsoDate; readonly format: TrainingFormat; readonly params: URLSearchParams; readonly say: (notice: Notice) => void }) {
  const { t, tf, fmt } = format;
  const ctx = runtime.data.ctx;
  const shown = trainingGoals(goals);
  const adding = params.get("sheet") === "goal";

  const remove = async (goal: Goal): Promise<void> => {
    const removed = await removeFrom(ctx, "goals", goal.id);
    if (!removed.ok) return say({ text: fill(t("failed"), { reason: removed.error }) });
    say({ text: t("g.removed"), undo: () => void saveGoal(ctx, goal) });
  };

  const addLink = (
    <Link className={buttonClassName("text")} to="/training/records?sheet=goal">
      {t("g.add")}
    </Link>
  );

  return (
    <>
      {adding && <AddGoal runtime={runtime} today={today} format={format} say={say} />}
      {shown.length === 0 ? (
        <EmptyState title={t("g.empty")} action={addLink}>
          {t("g.emptyBody")}
        </EmptyState>
      ) : (
        <Section title={t("g.title")} action={addLink}>
          <List label={t("g.title")}>
            {shown.map((goal) => {
              const measurable = goalMeasure(goal) !== null;
              const values = goalValuesFromRecords(goal, records);
              const progress = goalProgress(goal, values, today);
              const parts = [
                goal.subject ?? null,
                tf("g.from", { value: fmt.number(goal.startValue, 2), unit: goal.unit }),
                !measurable ? t(goal.subject === undefined ? "g.noSubject" : "g.noUnit") : progress.current === null ? t("g.noResult") : tf("g.now", { value: fmt.number(progress.current, 2), unit: goal.unit, percent: fmt.number(progress.fraction * 100, 0) }),
                goal.deadline === undefined ? null : tf(progress.expired && !progress.achieved ? "g.expired" : "g.by", { day: fmt.day(goal.deadline) }),
                progress.daysLeft === null || progress.expired ? null : tf("g.daysLeft", { count: String(progress.daysLeft) }),
                progress.achievedOn === null ? null : tf("g.reached", { day: fmt.day(progress.achievedOn) }),
              ].filter((x): x is string => x !== null);
              return (
                <ListItem
                  key={goal.id}
                  title={t(`g.kind.${goal.kind}`)}
                  description={parts.join(" · ")}
                  value={`${goal.direction === "decrease" ? "≤" : "≥"} ${fmt.number(goal.target, 2)} ${goal.unit}`}
                  action={
                    <Button variant="text" aria-label={tf("g.removeLabel", { kind: t(`g.kind.${goal.kind}`) })} onClick={() => void remove(goal)}>
                      {t("rec.remove")}
                    </Button>
                  }
                />
              );
            })}
          </List>
        </Section>
      )}
    </>
  );
}

function AddGoal({ runtime, today, format, say }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly format: TrainingFormat; readonly say: (notice: Notice) => void }) {
  const { t } = format;
  const navigate = useNavigate();
  const ctx = runtime.data.ctx;
  const [kind, setKind] = useState<GoalKind>("distance");
  const [target, setTarget] = useState("");
  const [start, setStart] = useState("");
  const [unit, setUnit] = useState("");
  const [subject, setSubject] = useState("");
  const [deadline, setDeadline] = useState("");
  const dateFormat = useDateFieldFormat();
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    const to = parseNumber(target);
    const from = parseNumber(start);
    if (to === null || from === null) return setError(t("g.badNumber"));
    if (unit.trim() === "") return setError(t("g.badUnit"));
    if (kind !== "custom" && subject.trim() === "") return setError(t("g.badSubject"));
    if (deadline !== "" && !isIsoDate(deadline)) return setError(t("e.badDay"));
    // The direction follows from where the person starts and where they want to get: a time goal is a lower number, a distance a higher one.
    const made = createGoal({
      id: ctx.newId(),
      kind,
      direction: to < from ? "decrease" : "increase",
      target: to,
      unit,
      ...(subject.trim() === "" ? {} : { subject }),
      startValue: from,
      startDay: today,
      ...(deadline !== "" && isIsoDate(deadline) ? { deadline } : {}),
    });
    if (!made.ok) return setError(made.error === "start-equals-target" ? t("g.sameValue") : made.error === "invalid-deadline" ? t("g.badDeadline") : t("g.badAll"));
    const written = await saveGoal(ctx, made.value);
    if (!written.ok) return setError(fill(t("failed"), { reason: written.error }));
    const goal = made.value;
    void navigate("/training/records", { replace: true });
    say({ text: t("g.saved"), undo: () => void removeFrom(ctx, "goals", goal.id) });
  };

  return (
    <Sheet title={t("g.add")} closeLabel={t("close")} onClose={() => void navigate("/training/records")} actions={<ActionBar primary={<Button onClick={() => void save()}>{t("g.save")}</Button>} />}>
      <div className={shared["sheetForm"]}>
        <label className={shared["selectRow"]}>
          {t("g.kind")}
          <Select value={kind} onChange={(event) => setKind(KINDS.find((k) => k === event.target.value) ?? "distance")}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`g.kind.${k}`)}
              </option>
            ))}
          </Select>
        </label>
        <Field label={t("g.subject")} value={subject} hint={t(kind === "custom" ? "log.optional" : "g.subjectHint")} onChange={(event) => setSubject(event.target.value)} />
        <div className={shared["pair"]}>
          <Field label={t("g.start")} value={start} inputMode="decimal" onChange={(event) => setStart(event.target.value)} />
          <Field label={t("g.target")} value={target} inputMode="decimal" onChange={(event) => setTarget(event.target.value)} />
        </div>
        <div className={shared["pair"]}>
          <Field label={t("g.unit")} value={unit} hint={t("g.unitHint")} onChange={(event) => setUnit(event.target.value)} />
          <DateField label={t("g.deadline")} format={dateFormat} today={today} value={deadline} min={today} hint={t("log.optional")} onChange={setDeadline} />
        </div>
        {error !== null && (
          <p className={shared["error"]} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
