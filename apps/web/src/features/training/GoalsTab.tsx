import { createGoal, goalProgress, isIsoDate, type Goal, type GoalKind, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, EmptyState, Field, List, ListItem, Section } from "@sinew/ui";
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
 * The training goals: what the person wants to reach and by when. A goal has no exercise or distance to look at, so Sinew cannot say how far along
 * it is: the progress is «not available: a decision is needed» (what a goal refers to), and only the days left and a stored «reached» are shown.
 */
export function GoalsTab({ runtime, goals, today, format, params, say }: { readonly runtime: AppRuntime; readonly goals: readonly Goal[]; readonly today: IsoDate; readonly format: TrainingFormat; readonly params: URLSearchParams; readonly say: (notice: Notice) => void }) {
  const { t, tf, fmt } = format;
  const ctx = runtime.data.ctx;
  const shown = trainingGoals(goals);
  const adding = params.get("sheet") === "add";

  const remove = async (goal: Goal): Promise<void> => {
    const removed = await removeFrom(ctx, "goals", goal.id);
    if (!removed.ok) return say({ text: fill(t("failed"), { reason: removed.error }) });
    say({ text: t("g.removed"), undo: () => void saveGoal(ctx, goal) });
  };

  return (
    <>
      {adding ? (
        <AddGoal runtime={runtime} today={today} format={format} say={say} />
      ) : (
        <div className={shared["actionRow"]}>
          <Link className={buttonClassName("filled")} to="/training/records?tab=goals&sheet=add">
            {t("g.add")}
          </Link>
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState title={t("g.empty")}>{t("g.emptyBody")}</EmptyState>
      ) : (
        <Section title={t("g.title")} meta={String(shown.length)} description={t("g.progressUnavailable")}>
          <List label={t("g.title")}>
            {shown.map((goal) => {
              const progress = goalProgress(goal, new Map(), today);
              const parts = [
                tf("g.from", { value: fmt.number(goal.startValue, 2), unit: goal.unit }),
                goal.deadline === undefined ? null : tf("g.by", { day: fmt.day(goal.deadline) }),
                progress.daysLeft === null ? null : tf("g.daysLeft", { count: String(progress.daysLeft) }),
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
  const [deadline, setDeadline] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    const to = parseNumber(target);
    const from = parseNumber(start);
    if (to === null || from === null) return setError(t("g.badNumber"));
    if (unit.trim() === "") return setError(t("g.badUnit"));
    if (deadline !== "" && !isIsoDate(deadline)) return setError(t("e.badDay"));
    // The direction follows from where the person starts and where they want to get: a time goal is a lower number, a distance a higher one.
    const made = createGoal({
      id: ctx.newId(),
      kind,
      direction: to < from ? "decrease" : "increase",
      target: to,
      unit,
      startValue: from,
      startDay: today,
      ...(deadline !== "" && isIsoDate(deadline) ? { deadline } : {}),
    });
    if (!made.ok) return setError(made.error === "start-equals-target" ? t("g.sameValue") : made.error === "invalid-deadline" ? t("g.badDeadline") : t("g.badAll"));
    const written = await saveGoal(ctx, made.value);
    if (!written.ok) return setError(fill(t("failed"), { reason: written.error }));
    const goal = made.value;
    void navigate("/training/records?tab=goals", { replace: true });
    say({ text: t("g.saved"), undo: () => void removeFrom(ctx, "goals", goal.id) });
  };

  return (
    <Card level="container" className={shared["sheet"]} aria-label={t("g.add")}>
      <div className={shared["form"]}>
        <h2 className={shared["formTitle"]}>{t("g.add")}</h2>
        <label className={shared["selectRow"]}>
          {t("g.kind")}
          <select className={shared["select"]} value={kind} onChange={(event) => setKind(KINDS.find((k) => k === event.target.value) ?? "distance")}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`g.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <div className={shared["pair"]}>
          <Field label={t("g.start")} value={start} inputMode="decimal" onChange={(event) => setStart(event.target.value)} />
          <Field label={t("g.target")} value={target} inputMode="decimal" onChange={(event) => setTarget(event.target.value)} />
        </div>
        <div className={shared["pair"]}>
          <Field label={t("g.unit")} value={unit} hint={t("g.unitHint")} onChange={(event) => setUnit(event.target.value)} />
          <Field label={t("g.deadline")} type="date" value={deadline} min={today} hint={t("log.optional")} onChange={(event) => setDeadline(event.target.value)} />
        </div>
        <ActionBar
          secondary={
            <Link className={buttonClassName("tonal")} to="/training/records?tab=goals">
              {t("e.cancel")}
            </Link>
          }
          primary={<Button onClick={() => void save()}>{t("g.save")}</Button>}
        />
        {error !== null && (
          <p className={shared["error"]} role="alert">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}
